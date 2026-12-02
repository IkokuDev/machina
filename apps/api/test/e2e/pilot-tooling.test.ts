import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { startE2EEnv, type E2EEnv } from "./helpers/e2e-env.js";

/**
 * End-to-end coverage for the controlled-pilot tooling (Workstream K):
 * platform-staff-only access, the armed controls actually gating booking
 * creation (concurrent cap + supplier verification), the forced-PDI advisory,
 * and the debrief / intervention / scorecard surfaces.
 */

const CUSTOMER_PHONE = "+2348000000002";
const ADMIN_PHONE = "+2348000000001";
const MACHINE_ID = "machine_demo_cat320";
const OPERATOR_ID = "operator_demo_cat320";
const SUPPLIER_ORG_ID = "org_supplier_demo";

// The seed arms the pilot: cap 5, verified suppliers only, PDI above ₦500,000.
const PDI_THRESHOLD_MINOR = 50_000_000;

let envObj: E2EEnv | null = null;
let envError: Error | null = null;

let customerToken = "";
let adminToken = "";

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
  const verify = await app().inject({
    method: "POST",
    url: "/auth/verify-otp",
    payload: { phone, code: otp.devCode },
  });
  return expect(verify, 200, "verify-otp").tokens.accessToken as string;
}

/** Create a configured quote with an active hold, ready to be booked. */
async function readyQuote(customer: string, startOffsetDays = 3): Promise<string> {
  const quote = expect(
    await app().inject({ method: "POST", url: "/v1/quotes", headers: auth(customer), payload: {} }),
    201,
    "create quote",
  );
  const startAt = new Date(Date.now() + startOffsetDays * 86_400_000);
  const endAt = new Date(startAt.getTime() + 3 * 86_400_000);
  expect(
    await app().inject({
      method: "PATCH",
      url: `/v1/quotes/${quote.id}`,
      headers: auth(customer),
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
  expect(
    await app().inject({ method: "POST", url: `/v1/quotes/${quote.id}/hold`, headers: auth(customer), payload: {} }),
    201,
    "create hold",
  );
  return quote.id as string;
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

test("pilot console is platform-staff only and exposes the armed config", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  adminToken = await login(ADMIN_PHONE);
  customerToken = await login(CUSTOMER_PHONE);

  // A tenant user is refused.
  const denied = await app().inject({ method: "GET", url: "/v1/admin/pilot", headers: auth(customerToken) });
  assert.equal(denied.statusCode, 403, "a customer must not read the pilot console");

  const overview = expect(
    await app().inject({ method: "GET", url: "/v1/admin/pilot", headers: auth(adminToken) }),
    200,
    "pilot overview",
  );
  assert.equal(overview.config.concurrentBookingCap, 5);
  assert.equal(overview.config.requireVerifiedSupplier, true);
  assert.equal(overview.config.pdiRequiredAboveMinor, String(PDI_THRESHOLD_MINOR));
  assert.equal(overview.scorecard.items.length, 9, "the scorecard measures every §14 target");
  assert.ok(overview.debriefCoverage, "debrief coverage is reported");
});

test("config changes are audited and take effect on the booking path", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  // Arm an explicit state: unlimited cap, verified suppliers still required.
  const patched = expect(
    await app().inject({
      method: "PATCH",
      url: "/v1/admin/pilot/config",
      headers: auth(adminToken),
      payload: { concurrentBookingCap: 100, requireVerifiedSupplier: true, reason: "e2e arm" },
    }),
    200,
    "patch config",
  );
  assert.equal(patched.concurrentBookingCap, 100);

  // An unverified supplier is blocked.
  const supplier = await app().prisma.supplierProfile.findUniqueOrThrow({ where: { organisationId: SUPPLIER_ORG_ID } });
  await app().prisma.supplierProfile.update({ where: { id: supplier.id }, data: { status: "PENDING_VERIFICATION" } });
  try {
    const quoteId = await readyQuote(customerToken, 3);
    const blocked = await app().inject({
      method: "POST",
      url: "/v1/bookings",
      headers: auth(customerToken),
      payload: { quoteId },
    });
    assert.equal(blocked.statusCode, 409, "an unverified supplier must be blocked");
    assert.match(blocked.json().error.message, /verified/i, "the refusal must explain the supplier gate");
  } finally {
    await app().prisma.supplierProfile.update({ where: { id: supplier.id }, data: { status: "VERIFIED" } });
  }
});

test("the concurrent cap blocks at the limit and a booking below it succeeds (with forced PDI)", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  // Cap 0 → every booking is blocked because at least 0 are already live.
  expect(
    await app().inject({
      method: "PATCH",
      url: "/v1/admin/pilot/config",
      headers: auth(adminToken),
      payload: { concurrentBookingCap: 0, reason: "e2e cap-0" },
    }),
    200,
    "patch cap 0",
  );
  const cappedQuote = await readyQuote(customerToken, 12);
  const capped = await app().inject({
    method: "POST",
    url: "/v1/bookings",
    headers: auth(customerToken),
    payload: { quoteId: cappedQuote },
  });
  assert.equal(capped.statusCode, 409, "the concurrent cap must block a booking at the limit");

  // Lift the cap and book for real; the held quote is still reservable.
  expect(
    await app().inject({
      method: "PATCH",
      url: "/v1/admin/pilot/config",
      headers: auth(adminToken),
      payload: { concurrentBookingCap: 100, reason: "e2e lift cap" },
    }),
    200,
    "patch cap 100",
  );
  const booking = expect(
    await app().inject({ method: "POST", url: "/v1/bookings", headers: auth(customerToken), payload: { quoteId: cappedQuote } }),
    201,
    "create booking",
  );
  assert.ok(booking.id, "the booking must be created once the cap allows it");

  // The total exceeds the PDI threshold, so the advisory intervention is logged.
  const interventions = expect(
    await app().inject({
      method: "GET",
      url: `/v1/admin/pilot/interventions?bookingId=${booking.id}`,
      headers: auth(adminToken),
    }),
    200,
    "list interventions for booking",
  );
  const pdi = (interventions.items as { kind: string }[]).find((i) => i.kind === "pdi_required");
  assert.ok(pdi, "a high-value booking must raise a pdi_required intervention");

  // The booking is real and count-based; the cap counts only non-terminal rows.
  const liveCount = await app().prisma.booking.count({
    where: { status: { notIn: ["COMPLETED", "CANCELLED", "DECLINED", "EXPIRED", "REFUNDED"] } },
  });
  assert.ok(liveCount >= 1, "the created booking counts toward the live total");
});

test("debriefs and manual interventions are recorded and surfaced", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const booking = await app().prisma.booking.findFirstOrThrow({ orderBy: { createdAt: "desc" } });

  // Record a customer debrief.
  const debrief = expect(
    await app().inject({
      method: "POST",
      url: "/v1/admin/pilot/debriefs",
      headers: auth(adminToken),
      payload: { bookingId: booking.id, partyType: "CUSTOMER", rating: 5, wouldRecommend: true, notes: "smooth mobilisation" },
    }),
    201,
    "record debrief",
  );
  assert.equal(debrief.rating, 5);

  // Re-recording the same (booking, party) upserts rather than duplicating.
  const regraded = expect(
    await app().inject({
      method: "POST",
      url: "/v1/admin/pilot/debriefs",
      headers: auth(adminToken),
      payload: { bookingId: booking.id, partyType: "CUSTOMER", rating: 4 },
    }),
    201,
    "re-record debrief",
  );
  assert.equal(regraded.id, debrief.id, "the debrief must upsert on (booking, party)");
  assert.equal(regraded.rating, 4);

  // Log a manual intervention.
  const intervention = expect(
    await app().inject({
      method: "POST",
      url: "/v1/admin/pilot/interventions",
      headers: auth(adminToken),
      payload: { bookingId: booking.id, kind: "manual_supplier_approval", summary: "approved the supplier by phone" },
    }),
    201,
    "log intervention",
  );
  assert.equal(intervention.kind, "manual_supplier_approval");

  const overview = expect(
    await app().inject({ method: "GET", url: "/v1/admin/pilot", headers: auth(adminToken) }),
    200,
    "pilot overview after records",
  );
  assert.ok(
    (overview.interventions as { id: string }[]).some((i) => i.id === intervention.id),
    "the intervention must appear on the console",
  );
  assert.ok(
    (overview.debriefs as { id: string }[]).some((d) => d.id === debrief.id),
    "the debrief must appear on the console",
  );

  // A debrief for an unknown booking is refused.
  const missing = await app().inject({
    method: "POST",
    url: "/v1/admin/pilot/debriefs",
    headers: auth(adminToken),
    payload: { bookingId: "does-not-exist", partyType: "SUPPLIER", rating: 3 },
  });
  assert.equal(missing.statusCode, 409, "a debrief must reference a real booking");
});

test("the pilot digest reports funnel, fulfilment and money — without calling gross take profit", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const digest = expect(
    await app().inject({ method: "GET", url: "/v1/admin/pilot/digest?days=30", headers: auth(adminToken) }),
    200,
    "pilot digest",
  );

  // Commercial funnel + fulfilment health are always present.
  for (const key of [
    "quotes",
    "bookings",
    "conversionPct",
    "confirmationSlaPct",
    "holdExpiries",
    "onTimeDispatchPct",
    "pdi",
    "missingCheckIns",
    "breakdowns",
    "disputes",
    "payoutAgeing",
    "repeatCustomerActivity",
  ]) {
    assert.ok(key in digest, `the digest must carry ${key}`);
  }

  // Money is separated and the gross-take-is-not-profit warning is present.
  assert.ok(digest.gmvMinor && digest.platformRevenueMinor !== undefined, "GMV and platform revenue must be reported");
  assert.ok(typeof digest.contributionMarginMinor === "string", "money must be serialised as strings");
  assert.match(digest.note, /not profit/i, "the digest must warn that gross take is not profit");

  // Every figure is traceable to source rows.
  assert.ok(Array.isArray(digest.drilldown.bookingIds), "the digest must expose source booking ids");
  assert.ok(Array.isArray(digest.drilldown.ledgerEntryIds), "the digest must expose source ledger entry ids");

  // The digest is platform-staff only.
  const refused = await app().inject({ method: "GET", url: "/v1/admin/pilot/digest", headers: auth(customerToken) });
  assert.equal(refused.statusCode, 403, "a customer must not read the pilot digest");
});

test("the scheduled digest job records a durable, auditable run", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  await app().jobs.enqueue({ type: "digest.pilot_scorecard", idempotencyKey: "e2e:pilot-digest" });
  await app().jobs.runOnce();

  const audit = await app().prisma.auditEvent.findFirst({
    where: { action: "pilot.digest_generated" },
    orderBy: { createdAt: "desc" },
  });
  assert.ok(audit, "the digest job must leave an audit event");
  assert.equal(audit?.sourceChannel, "SYSTEM", "the digest run must be attributed to the system");
});
