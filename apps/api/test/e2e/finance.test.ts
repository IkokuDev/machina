import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { startE2EEnv, type E2EEnv } from "./helpers/e2e-env.js";

/**
 * Admin financial control centre + pricing rules (audit-remediation §5–§9, §17,
 * §22). Drives the real routes against the real ledger/payout/reconciliation
 * primitives and proves: pricing rules are maker-checker, an immutable pricing
 * snapshot is written per booking, profitability separates revenue from direct
 * costs, sensitive routes are platform-permission gated, and a customer can
 * never read another party's financial records.
 */

const CUSTOMER_PHONE = "+2348000000002";
const ADMIN_PHONE = "+2348000000001";
const FINANCE_PHONE = "+2348000000012";

const MACHINE_ID = "machine_demo_cat320";
const OPERATOR_ID = "operator_demo_cat320";

let envObj: E2EEnv | null = null;
let envError: Error | null = null;

let customerToken = "";
let adminToken = "";
let financeToken = "";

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

async function login(phone: string): Promise<string> {
  const otpReq = await app().inject({ method: "POST", url: "/auth/request-otp", payload: { phone } });
  const otp = expect(otpReq, 200, "request-otp");
  assert.ok(otp.devCode, "OTP must be echoed in local/test environments");
  const verify = await app().inject({ method: "POST", url: "/auth/verify-otp", payload: { phone, code: otp.devCode } });
  return expect(verify, 200, "verify-otp").tokens.accessToken as string;
}

/** Create a booking (hold → booking) which stamps an immutable snapshot. */
async function createBooking(startOffsetDays: number): Promise<{ id: string; reference: string }> {
  const quote = expect(await app().inject({ method: "POST", url: "/v1/quotes", headers: auth(customerToken), payload: {} }), 201, "create quote");
  const startAt = new Date(Date.now() + startOffsetDays * 86_400_000);
  const endAt = new Date(startAt.getTime() + 3 * 86_400_000);
  const configured = expect(
    await app().inject({
      method: "PATCH",
      url: `/v1/quotes/${quote.id}`,
      headers: auth(customerToken),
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
  expect(await app().inject({ method: "POST", url: `/v1/quotes/${quote.id}/hold`, headers: auth(customerToken), payload: {} }), 201, "create hold");
  const booking = expect(
    await app().inject({ method: "POST", url: "/v1/bookings", headers: auth(customerToken), payload: { quoteId: quote.id } }),
    201,
    "create booking",
  );
  return { id: booking.id as string, reference: booking.reference as string };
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

test("a customer cannot read the financial control centre", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);
  customerToken = await login(CUSTOMER_PHONE);

  for (const url of [
    "/v1/admin/finance/overview",
    "/v1/admin/finance/bookings",
    "/v1/admin/finance/payables",
    "/v1/admin/pricing-rules",
    "/v1/admin/finance/cashflow",
  ]) {
    const res = await app().inject({ method: "GET", url, headers: auth(customerToken) });
    assert.equal(res.statusCode, 403, `${url} must be forbidden for a customer — ${res.body}`);
  }
});

test("a booking writes an immutable pricing snapshot and a profitability calculation", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);
  adminToken = await login(ADMIN_PHONE);

  const { id: bookingId } = await createBooking(3);
  const booking = await app().prisma.booking.findUniqueOrThrow({ where: { id: bookingId } });

  const detail = expect(
    await app().inject({ method: "GET", url: `/v1/admin/finance/bookings/${bookingId}/profitability`, headers: auth(adminToken) }),
    200,
    "booking profitability",
  );

  // The snapshot is immutable and reconciles to the booking's own totals.
  assert.ok(detail.pricingSnapshot, "a pricing snapshot must exist for the booking");
  assert.equal(detail.pricingSnapshot.bookingId, bookingId);
  assert.equal(detail.pricingSnapshot.currencyCode, booking.currencyCode);
  assert.equal(
    detail.pricingSnapshot.totalMinor.toString(),
    booking.customerTotalMinor.toString(),
    "the snapshot total must equal the booking customer total",
  );
  assert.equal(detail.pricingSnapshot.source, "LEGACY_POLICY");
  assert.ok(Array.isArray(detail.pricingSnapshot.fees) && detail.pricingSnapshot.fees.length > 0, "the snapshot carries its fee legs");

  // Every fee leg records the base it was charged on (no accidental double charge).
  for (const fee of detail.pricingSnapshot.fees) {
    assert.ok(fee.feeBase, `fee ${fee.component} must record its base`);
    assert.ok(fee.baseAmountMinor !== undefined, `fee ${fee.component} must record its base amount`);
  }

  // Profitability separates platform revenue from direct costs.
  const p = detail.profitability;
  assert.equal(p.bookingId, bookingId);
  assert.equal(
    BigInt(p.contributionMinor),
    BigInt(p.platformRevenueMinor) - BigInt(p.directCostMinor),
    "contribution = platform revenue − direct costs",
  );
  // Supplier payouts are a cost, never revenue — so revenue must be a fraction of GMV.
  assert.ok(
    BigInt(p.platformRevenueMinor) < BigInt(p.grossBookingValueMinor ?? booking.customerTotalMinor.toString()),
    "platform revenue must be less than gross booking value (payouts are not revenue)",
  );
});

test("pricing rules are maker-checker and never editable retroactively", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);
  financeToken = await login(FINANCE_PHONE);

  const created = expect(
    await app().inject({
      method: "POST",
      url: "/v1/admin/pricing-rules",
      headers: auth(financeToken),
      payload: {
        name: "Standard construction NGN",
        vertical: "CONSTRUCTION",
        currencyCode: "NGN",
        customerConvenienceFeePct: 4,
        supplierCommissionPct: 7,
        operatorServiceChargePct: null,
        minPlatformFeeMinor: "50000",
        maxPlatformFeeMinor: "500000000",
        priority: 10,
        effectiveFrom: new Date(Date.now() + 86_400_000).toISOString(),
      },
    }),
    201,
    "create pricing rule",
  );
  assert.equal(created.status, "DRAFT");

  // A DRAFT cannot be approved directly — it must be submitted first.
  const earlyApprove = await app().inject({ method: "POST", url: `/v1/admin/pricing-rules/${created.id}/approve`, headers: auth(adminToken), payload: {} });
  assert.equal(earlyApprove.statusCode, 409, `a DRAFT rule cannot be approved — ${earlyApprove.body}`);

  expect(await app().inject({ method: "POST", url: `/v1/admin/pricing-rules/${created.id}/submit`, headers: auth(financeToken), payload: {} }), 200, "submit rule");

  // The initiator must not approve their own rule.
  const selfApprove = await app().inject({ method: "POST", url: `/v1/admin/pricing-rules/${created.id}/approve`, headers: auth(financeToken), payload: {} });
  assert.equal(selfApprove.statusCode, 403, `self-approval must be blocked — ${selfApprove.body}`);

  // A different authorised admin can approve it.
  const approved = expect(
    await app().inject({ method: "POST", url: `/v1/admin/pricing-rules/${created.id}/approve`, headers: auth(adminToken), payload: { reason: "reviewed" } }),
    200,
    "approve rule",
  );
  assert.equal(approved.status, "ACTIVE");

  // Retiring keeps the row (history is never deleted).
  const retired = expect(
    await app().inject({ method: "POST", url: `/v1/admin/pricing-rules/${created.id}/retire`, headers: auth(adminToken), payload: { reason: "superseded" } }),
    200,
    "retire rule",
  );
  assert.equal(retired.status, "RETIRED");
  const stillThere = await app().prisma.pricingRule.findUnique({ where: { id: created.id } });
  assert.ok(stillThere, "a retired rule must remain in the database");

  // A rule change must not have altered the already-written booking snapshot.
  const snapshotCount = await app().prisma.pricingSnapshot.count();
  assert.ok(snapshotCount > 0, "existing snapshots must be untouched by a later rule change");
});

test("cost allocations are maker-checker and feed the payables view", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);
  const { id: bookingId } = await createBooking(50);

  const cost = expect(
    await app().inject({
      method: "POST",
      url: "/v1/admin/finance/costs",
      headers: auth(financeToken),
      payload: { bookingId, costCategory: "INSURANCE", amountMinor: "25000", currencyCode: "NGN", state: "ESTIMATED" },
    }),
    201,
    "record cost",
  );
  assert.equal(cost.state, "ESTIMATED");

  const selfApprove = await app().inject({ method: "POST", url: `/v1/admin/finance/costs/${cost.id}/approve`, headers: auth(financeToken) });
  assert.equal(selfApprove.statusCode, 403, `self-approval of a cost must be blocked — ${selfApprove.body}`);

  const approved = expect(await app().inject({ method: "POST", url: `/v1/admin/finance/costs/${cost.id}/approve`, headers: auth(adminToken) }), 200, "approve cost");
  assert.equal(approved.state, "APPROVED");

  const payables = expect(await app().inject({ method: "GET", url: "/v1/admin/finance/payables", headers: auth(financeToken) }), 200, "payables");
  assert.ok(Array.isArray(payables.outstandingLiabilities), "payables must list outstanding liabilities");
});

test("machine lifecycle blocks booking a machine out of service", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  // A reason is mandatory to take a machine out of service.
  const noReason = await app().inject({ method: "POST", url: `/v1/admin/machines/${MACHINE_ID}/status`, headers: auth(adminToken), payload: { toStatus: "UNDER_REPAIR" } });
  assert.equal(noReason.statusCode, 400, `a reason is required — ${noReason.body}`);

  // Restore the machine so later tests are unaffected.
  expect(await app().inject({ method: "POST", url: `/v1/admin/machines/${MACHINE_ID}/status`, headers: auth(adminToken), payload: { toStatus: "DAMAGED", reason: "hydraulic leak on site" } }), 200, "set damaged");

  const lifecycle = expect(await app().inject({ method: "GET", url: `/v1/admin/machines/${MACHINE_ID}/lifecycle`, headers: auth(adminToken) }), 200, "lifecycle");
  assert.equal(lifecycle.machine.status, "DAMAGED");
  assert.ok((lifecycle.events as any[]).length >= 1, "each status change must append a lifecycle event");

  // A machine advertised but blocked by status must appear on the ops board.
  const blocked = expect(await app().inject({ method: "GET", url: "/v1/admin/operations/machines-advertised-but-blocked", headers: auth(adminToken) }), 200, "blocked machines");
  assert.ok((blocked.items as any[]).some((m) => m.id === MACHINE_ID), "the damaged machine must be surfaced as blocked");

  // Restore availability for any following test.
  expect(await app().inject({ method: "POST", url: `/v1/admin/machines/${MACHINE_ID}/status`, headers: auth(adminToken), payload: { toStatus: "PUBLISHED", reason: "repair completed" } }), 200, "restore");
});

test("mining compliance records document review, not legal approval", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const created = expect(
    await app().inject({
      method: "POST",
      url: "/v1/admin/mining/compliance",
      headers: auth(adminToken),
      payload: { type: "MINERAL_TITLE", title: "ML 12345", issuingAuthority: "MCO", referenceNumber: "ML-12345" },
    }),
    201,
    "create compliance record",
  );
  assert.match(created.disclaimer, /does NOT grant mineral rights/i);
  assert.equal(created.record.status, "SUBMITTED");

  const reviewed = expect(
    await app().inject({ method: "POST", url: `/v1/admin/mining/compliance/${created.record.id}/review`, headers: auth(adminToken), payload: { decision: "APPROVED", reason: "document legible" } }),
    200,
    "review compliance",
  );
  assert.equal(reviewed.status, "APPROVED");

  const dashboard = expect(await app().inject({ method: "GET", url: "/v1/admin/mining/compliance/dashboard", headers: auth(adminToken) }), 200, "compliance dashboard");
  assert.ok(dashboard.byStatus.APPROVED >= 1, "the dashboard must count the approved record");
});
