import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { startE2EEnv, type E2EEnv } from "./helpers/e2e-env.js";

/**
 * Financial control-centre safety controls (audit-remediation §6, §13, §14, §19).
 *
 * Proves on the real application and real migrations that:
 *  * tenant isolation holds — a customer and an organisation finance reviewer
 *    can never read the platform financial control centre (§19);
 *  * a stored pricing snapshot is immutable across a later pricing-rule change
 *    (§6);
 *  * overlapping resource requests are refused, and an operator conflict is a
 *    hard constraint (§13);
 *  * a machine taken out of service cannot be booked (§14).
 */

const CUSTOMER_PHONE = "+2348000000002"; // also the contractor organisation owner
const ADMIN_PHONE = "+2348000000001";
const FINANCE_PHONE = "+2348000000012";
const ORG_FINANCE_PHONE = "+2348000000021"; // FINANCE_REVIEWER through the contractor org

const MACHINE_ID = "machine_demo_cat320";
const OPERATOR_ID = "operator_demo_cat320";

let envObj: E2EEnv | null = null;
let envError: Error | null = null;

let customerToken = "";
let adminToken = "";
let financeToken = "";
let orgFinanceToken = "";

function app(): FastifyInstance {
  assert.ok(envObj, "e2e environment must be started");
  return envObj.app;
}

function auth(token: string) {
  return { authorization: `Bearer ${token}` };
}

function expect(res: LightMyRequestResponse, status: number, ctx: string): any {
  assert.equal(res.statusCode, status, `${ctx}: expected ${status}, got ${res.statusCode} — ${res.body}`);
  return res.statusCode === 204 ? null : res.json();
}

let ipSeq = 0;
function clientIp(): string {
  ipSeq += 1;
  return `10.66.${Math.floor(ipSeq / 250)}.${ipSeq % 250}`;
}

async function login(phone: string): Promise<string> {
  const otpReq = await app().inject({ method: "POST", url: "/auth/request-otp", payload: { phone }, remoteAddress: clientIp() });
  const otp = expect(otpReq, 200, `request-otp ${phone}`);
  assert.ok(otp.devCode, "OTP must be echoed in local/test environments");
  const verify = await app().inject({
    method: "POST",
    url: "/auth/verify-otp",
    payload: { phone, code: otp.devCode },
    remoteAddress: clientIp(),
  });
  return expect(verify, 200, `verify-otp ${phone}`).tokens.accessToken as string;
}

/** Create a quote, configure it for the demo machine + operator and hold it. */
async function configureAndHold(startOffsetDays: number, token: string): Promise<{ quoteId: string; holdStatus: number; holdBody: any }> {
  const quote = expect(await app().inject({ method: "POST", url: "/v1/quotes", headers: auth(token), payload: {} }), 201, "create quote");
  const startAt = new Date(Date.now() + startOffsetDays * 86_400_000);
  const endAt = new Date(startAt.getTime() + 3 * 86_400_000);
  const configured = expect(
    await app().inject({
      method: "PATCH",
      url: `/v1/quotes/${quote.id}`,
      headers: auth(token),
      payload: {
        currentStep: 5,
        machineId: MACHINE_ID,
        operatorSource: "PLATFORM",
        operatorProfileId: OPERATOR_ID,
        startAt: startAt.toISOString(),
        endAt: endAt.toISOString(),
        fuelMode: "DRY",
      },
    }),
    200,
    "configure quote",
  );
  assert.deepEqual(configured.issues, [], `configuration issues: ${JSON.stringify(configured.issues)}`);
  const hold = await app().inject({ method: "POST", url: `/v1/quotes/${quote.id}/hold`, headers: auth(token), payload: {} });
  return { quoteId: quote.id as string, holdStatus: hold.statusCode, holdBody: hold.statusCode === 204 ? null : hold.json() };
}

before(async () => {
  try {
    envObj = await startE2EEnv();
  } catch (err) {
    envError = err as Error;
  }
});

after(async () => {
  if (envObj) await envObj.stop();
});

test("tenant isolation: neither an organisation finance reviewer nor a customer reaches the platform finance centre (§19)", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);
  customerToken = await login(CUSTOMER_PHONE);
  orgFinanceToken = await login(ORG_FINANCE_PHONE);
  financeToken = await login(FINANCE_PHONE);

  const urls = [
    "/v1/admin/finance/overview",
    "/v1/admin/finance/bookings",
    "/v1/admin/finance/payables",
    "/v1/admin/finance/settlements",
    "/v1/admin/finance/cashflow",
    "/v1/admin/finance/reports",
    "/v1/admin/pricing-rules",
  ];
  for (const url of urls) {
    assert.equal(
      (await app().inject({ method: "GET", url, headers: auth(customerToken) })).statusCode,
      403,
      `${url} must refuse a customer`,
    );
    assert.equal(
      (await app().inject({ method: "GET", url, headers: auth(orgFinanceToken) })).statusCode,
      403,
      `${url} must refuse an organisation finance reviewer (platform permission, not an org role)`,
    );
  }

  // Positive control: the platform finance admin can read the same surface.
  assert.equal(
    (await app().inject({ method: "GET", url: "/v1/admin/finance/overview", headers: auth(financeToken) })).statusCode,
    200,
    "platform finance staff must retain access",
  );
});

test("a stored pricing snapshot is immutable across a later pricing-rule change (§6)", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);
  adminToken = await login(ADMIN_PHONE);

  const { quoteId, holdStatus, holdBody } = await configureAndHold(300, customerToken);
  assert.equal(holdStatus, 201, `the hold must succeed — ${JSON.stringify(holdBody)}`);
  const booking = expect(
    await app().inject({ method: "POST", url: "/v1/bookings", headers: auth(customerToken), payload: { quoteId } }),
    201,
    "create booking",
  );

  const before = expect(
    await app().inject({ method: "GET", url: `/v1/admin/finance/bookings/${booking.id}/profitability`, headers: auth(adminToken) }),
    200,
    "read snapshot",
  ).pricingSnapshot;
  assert.ok(before, "a snapshot must exist for the booking");
  const beforeFees = before.fees.map((f: any) => `${f.component}:${f.feeBase}:${f.amountMinor}`);

  // Introduce and activate a brand-new pricing rule AFTER the booking exists.
  const rule = expect(
    await app().inject({
      method: "POST",
      url: "/v1/admin/pricing-rules",
      headers: auth(financeToken),
      payload: {
        name: "Late rule must not rewrite history",
        vertical: "CONSTRUCTION",
        currencyCode: "NGN",
        customerConvenienceFeePct: 25,
        supplierCommissionPct: 25,
        effectiveFrom: new Date(Date.now() + 86_400_000).toISOString(),
      },
    }),
    201,
    "create late rule",
  );
  expect(await app().inject({ method: "POST", url: `/v1/admin/pricing-rules/${rule.id}/submit`, headers: auth(financeToken), payload: {} }), 200, "submit");
  const approved = expect(
    await app().inject({ method: "POST", url: `/v1/admin/pricing-rules/${rule.id}/approve`, headers: auth(adminToken), payload: { reason: "activated late" } }),
    200,
    "approve",
  );
  assert.equal(approved.status, "ACTIVE");

  const after = expect(
    await app().inject({ method: "GET", url: `/v1/admin/finance/bookings/${booking.id}/profitability`, headers: auth(adminToken) }),
    200,
    "re-read snapshot",
  ).pricingSnapshot;

  // The stored snapshot is byte-for-byte the same: a later rule change cannot
  // rewrite an existing booking's financial history.
  assert.equal(after.id, before.id, "the snapshot row is unchanged");
  assert.equal(after.totalMinor.toString(), before.totalMinor.toString(), "the snapshot total is unchanged");
  assert.equal(after.customerFeeMinor.toString(), before.customerFeeMinor.toString(), "the snapshot fee is unchanged");
  assert.deepEqual(after.fees.map((f: any) => `${f.component}:${f.feeBase}:${f.amountMinor}`), beforeFees, "every fee leg is unchanged");
});

test("overlapping resource requests are refused and an operator conflict is a hard constraint (§13)", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  // First hold occupies the machine + operator for the window.
  const first = await configureAndHold(400, customerToken);
  assert.equal(first.holdStatus, 201, `the first hold must succeed — ${JSON.stringify(first.holdBody)}`);

  // A second, overlapping request for the same machine + operator is refused.
  const second = await configureAndHold(400, customerToken);
  assert.equal(second.holdStatus, 409, `an overlapping hold must be refused — ${JSON.stringify(second.holdBody)}`);
  const conflicts = second.holdBody?.error?.details?.conflicts ?? [];
  assert.ok(Array.isArray(conflicts) && conflicts.length > 0, "the refusal must name the conflicting resource(s)");
  assert.ok(
    conflicts.some((c: any) => c.resource === "MACHINE"),
    `a machine conflict must be reported — got ${JSON.stringify(conflicts)}`,
  );
  assert.ok(
    conflicts.some((c: any) => c.resource === "OPERATOR"),
    `an operator conflict must be reported (hard constraint) — got ${JSON.stringify(conflicts)}`,
  );
});

test("a machine taken out of service cannot be booked (§14)", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  // Take the machine out of service (a reason is mandatory) …
  expect(
    await app().inject({ method: "POST", url: `/v1/admin/machines/${MACHINE_ID}/status`, headers: auth(adminToken), payload: { toStatus: "MAINTENANCE_REQUIRED", reason: "scheduled service" } }),
    200,
    "set maintenance",
  );

  // … then any attempt to hold a booking on it is refused before a hold exists.
  const blocked = await configureAndHold(500, customerToken);
  assert.equal(blocked.holdStatus, 409, `a machine out of service must not be bookable — ${JSON.stringify(blocked.holdBody)}`);

  // Restore availability so the machine is bookable again.
  expect(
    await app().inject({ method: "POST", url: `/v1/admin/machines/${MACHINE_ID}/status`, headers: auth(adminToken), payload: { toStatus: "PUBLISHED", reason: "service completed" } }),
    200,
    "restore",
  );
  const restored = await configureAndHold(600, customerToken);
  assert.equal(restored.holdStatus, 201, "a restored machine is bookable again");
});
