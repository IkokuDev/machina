import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { startE2EEnv, type E2EEnv } from "./helpers/e2e-env.js";

/**
 * Payout-release state guard (pilot hardening, Part 4 #6).
 *
 * No payout may leave escrow unless the booking, its required inspection, an
 * open breakdown incident, an open dispute and reconciliation all agree that it
 * may. The guard lives on the server (`releasePayout`), not only in the finance
 * web UI, and every refusal carries a stable code so an operator can act on it.
 * These tests drive each blocking state over the same HTTP routes production
 * uses and assert the exact code returned with each refusal.
 */

const CUSTOMER_PHONE = "+2348000000002";
const ADMIN_PHONE = "+2348000000001";

const MACHINE_ID = "machine_demo_cat320";
const OPERATOR_ID = "operator_demo_cat320";
const LOWBED_ID = "lowbed_demo_01";
const TECHNICIAN_PROFILE_ID = "technician_demo_01";

let envObj: E2EEnv | null = null;
let envError: Error | null = null;

let customerToken = "";
let adminToken = "";
let adminUserId = "";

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
  const otp = expect(
    await app().inject({ method: "POST", url: "/auth/request-otp", payload: { phone } }),
    200,
    "request-otp",
  );
  assert.ok(otp.devCode, "OTP must be echoed in local/test environments");
  const verify = expect(
    await app().inject({ method: "POST", url: "/auth/verify-otp", payload: { phone, code: otp.devCode } }),
    200,
    "verify-otp",
  );
  return verify.tokens.accessToken as string;
}

/** A paid, PDI-required booking with an inspection order already raised. */
async function createPaidPdiBooking(startOffsetDays: number): Promise<{ bookingId: string; orderId: string }> {
  const quote = expect(
    await app().inject({ method: "POST", url: "/v1/quotes", headers: auth(customerToken), payload: {} }),
    201,
    "create quote",
  );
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
        includeLowbed: true,
        lowbedVehicleId: LOWBED_ID,
        includePdi: true,
        technicianProfileId: TECHNICIAN_PROFILE_ID,
      },
    }),
    200,
    "configure quote",
  );
  assert.deepEqual(configured.issues, [], `configuration issues: ${JSON.stringify(configured.issues)}`);

  expect(
    await app().inject({ method: "POST", url: `/v1/quotes/${quote.id}/hold`, headers: auth(customerToken), payload: {} }),
    201,
    "create hold",
  );
  const booking = expect(
    await app().inject({ method: "POST", url: "/v1/bookings", headers: auth(customerToken), payload: { quoteId: quote.id } }),
    201,
    "create booking",
  );
  for (const participant of booking.participants as { id: string }[]) {
    expect(
      await app().inject({
        method: "POST",
        url: `/v1/bookings/${booking.id}/participants/${participant.id}/confirm`,
        headers: auth(customerToken),
        payload: { decision: "CONFIRM" },
      }),
      200,
      "confirm participant",
    );
  }
  const intent = expect(
    await app().inject({
      method: "POST",
      url: `/v1/bookings/${booking.id}/payment-intent`,
      headers: auth(customerToken),
      payload: {},
    }),
    201,
    "create payment intent",
  );
  expect(
    await app().inject({ method: "POST", url: `/v1/payments/intents/${intent.id}/verify`, headers: auth(customerToken), payload: {} }),
    200,
    "verify payment",
  );

  const order = await app().prisma.pDIOrder.findFirstOrThrow({ where: { bookingId: booking.id } });
  return { bookingId: booking.id, orderId: order.id };
}

/** Submit a passing checklist for an inspection (the DVI is cleared). */
async function passPdi(orderId: string) {
  const submitted = expect(
    await app().inject({
      method: "POST",
      url: `/v1/pdi/${orderId}/submit`,
      headers: auth(adminToken),
      payload: { summary: "all clear", items: [{ code: "ENGINE", label: "Engine", passed: true }] },
    }),
    200,
    "submit passing PDI",
  );
  assert.equal(submitted.status, "PASSED");
}

/**
 * The smallest pending payout on a booking. The technician payout is well below
 * the dual-control threshold, so a single release call settles it and the test
 * exercises the state guard rather than the approval rule.
 */
async function firstPendingPayout(bookingId: string): Promise<{ id: string; amountMinor: string }> {
  const payout = await app().prisma.payout.findFirstOrThrow({
    where: { bookingId, status: "PENDING" },
    orderBy: { amountMinor: "asc" },
  });
  return { id: payout.id, amountMinor: payout.amountMinor.toString() };
}

async function attemptRelease(payoutId: string): Promise<LightMyRequestResponse> {
  return app().inject({
    method: "POST",
    url: `/v1/payouts/${payoutId}/release`,
    headers: auth(adminToken),
    payload: { reason: "payout guard e2e" },
  });
}

/**
 * Mark a booking terminal so it no longer counts against the pilot's concurrent
 * booking cap, freeing capacity for the next test.
 */
async function closeBooking(bookingId: string) {
  await app().prisma.booking.update({ where: { id: bookingId }, data: { status: "CANCELLED" } });
}

function blockCode(res: LightMyRequestResponse): string | undefined {
  return res.json().error?.details?.code;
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

test("a payout is blocked while the booking is not dispatch-ready and while its inspection is pending", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  customerToken = await login(CUSTOMER_PHONE);
  adminToken = await login(ADMIN_PHONE);
  adminUserId = expect(await app().inject({ method: "GET", url: "/me", headers: auth(adminToken) }), 200, "read admin").id;

  const { bookingId, orderId } = await createPaidPdiBooking(3);
  const payout = await firstPendingPayout(bookingId);

  // Booking is in PDI_PENDING — the work the payout is paying for has not started.
  const beforePdi = await attemptRelease(payout.id);
  assert.equal(beforePdi.statusCode, 409, `release before dispatch must be refused — ${beforePdi.body}`);
  assert.equal(blockCode(beforePdi), "PAYOUT_BOOKING_NOT_DISPATCH_READY");

  // Force the exact precondition for the inspection guard: the booking has been
  // advanced to DISPATCH_READY but the inspection is still SCHEDULED.
  await app().prisma.booking.update({ where: { id: bookingId }, data: { status: "DISPATCH_READY" } });

  const pdiPending = await attemptRelease(payout.id);
  assert.equal(pdiPending.statusCode, 409, `release with a pending inspection must be refused — ${pdiPending.body}`);
  assert.equal(blockCode(pdiPending), "PAYOUT_PDI_PENDING");

  // Clearing the inspection releases the booking and the payout becomes releasable.
  await passPdi(orderId);
  const released = expect(await attemptRelease(payout.id), 200, "release after a cleared inspection");
  assert.equal(released.status, "PAID");

  await closeBooking(bookingId);
});

test("a payout is blocked after a failed inspection", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const { bookingId, orderId } = await createPaidPdiBooking(30);
  const payout = await firstPendingPayout(bookingId);

  const failed = expect(
    await app().inject({
      method: "POST",
      url: `/v1/pdi/${orderId}/submit`,
      headers: auth(adminToken),
      payload: { summary: "boom leak", items: [{ code: "HYDRAULICS", label: "Hydraulics", passed: false, note: "leak" }] },
    }),
    200,
    "submit failing PDI",
  );
  assert.equal(failed.status, "FAILED");

  // The booking sits in PDI_FAILED, which is not a dispatch-ready state.
  const closed = await attemptRelease(payout.id);
  assert.equal(closed.statusCode, 409, `release after a failed inspection must be refused — ${closed.body}`);
  assert.equal(blockCode(closed), "PAYOUT_BOOKING_NOT_DISPATCH_READY");

  // Defence in depth: even if the booking had been forced dispatch-ready, the
  // failed inspection must still refuse the release.
  await app().prisma.booking.update({ where: { id: bookingId }, data: { status: "DISPATCH_READY" } });
  const blocked = await attemptRelease(payout.id);
  assert.equal(blocked.statusCode, 409, `release with a failed inspection must be refused — ${blocked.body}`);
  assert.equal(blockCode(blocked), "PAYOUT_PDI_FAILED");

  const stored = await app().prisma.payout.findUniqueOrThrow({ where: { id: payout.id } });
  assert.equal(stored.status, "PENDING", "a refused payout must remain PENDING");

  await closeBooking(bookingId);
});

test("a payout is blocked by an open incident and by an open dispute", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const { bookingId, orderId } = await createPaidPdiBooking(60);
  await passPdi(orderId);
  const payout = await firstPendingPayout(bookingId);

  const incident = await app().prisma.breakdownIncident.create({
    data: { bookingId, occurredAt: new Date(), description: "hydraulic failure on site", status: "OPEN" },
  });
  const withIncident = await attemptRelease(payout.id);
  assert.equal(withIncident.statusCode, 409, `release with an open incident must be refused — ${withIncident.body}`);
  assert.equal(blockCode(withIncident), "PAYOUT_INCIDENT_OPEN");

  await app().prisma.breakdownIncident.update({ where: { id: incident.id }, data: { status: "RESOLVED", resolvedAt: new Date() } });

  const dispute = await app().prisma.disputeCase.create({
    data: { bookingId, openedById: adminUserId, category: "DAMAGE", description: "customer disputes damage", status: "OPEN" },
  });
  const withDispute = await attemptRelease(payout.id);
  assert.equal(withDispute.statusCode, 409, `release with an open dispute must be refused — ${withDispute.body}`);
  assert.equal(blockCode(withDispute), "PAYOUT_DISPUTE_OPEN");

  await app().prisma.disputeCase.update({ where: { id: dispute.id }, data: { status: "RESOLVED", resolvedAt: new Date() } });

  const released = expect(await attemptRelease(payout.id), 200, "release once incident and dispute are resolved");
  assert.equal(released.status, "PAID");

  await closeBooking(bookingId);
});

test("a payout is blocked by unresolved reconciliation findings", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const { bookingId, orderId } = await createPaidPdiBooking(90);
  await passPdi(orderId);
  const payout = await firstPendingPayout(bookingId);

  // A payout marked PAID with no matching ledger debit — a lost posting. The
  // escrow balance can still look fine, so only reconciliation catches it.
  await app().prisma.payout.create({
    data: { bookingId, payeeType: "SUPPLIER", amountMinor: 1_000_000n, currencyCode: "NGN", status: "PAID", paidAt: new Date() },
  });

  const blocked = await attemptRelease(payout.id);
  assert.equal(blocked.statusCode, 409, `release with a reconciliation finding must be refused — ${blocked.body}`);
  assert.equal(blockCode(blocked), "PAYOUT_RECONCILIATION_FLAGGED");

  await closeBooking(bookingId);
});

test("a closed booking cannot release a payout; a released payout is idempotent and audited", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const { bookingId, orderId } = await createPaidPdiBooking(120);
  await passPdi(orderId);

  const payouts = await app().prisma.payout.findMany({
    where: { bookingId, status: "PENDING" },
    orderBy: { amountMinor: "asc" },
  });
  assert.ok(payouts.length >= 2, "a fulfilled booking must raise several payout obligations");
  const first = payouts[0]!;
  const second = payouts[1]!;

  // A successful release is recorded once.
  const released = expect(await attemptRelease(first.id), 200, "first release");
  assert.equal(released.status, "PAID");
  const releaseAudits = await app().prisma.auditEvent.findMany({
    where: { entityType: "Payout", entityId: first.id, action: "payout.released" },
  });
  assert.equal(releaseAudits.length, 1, "a successful release must leave exactly one audit event");
  assert.equal(releaseAudits[0]?.actorUserId, adminUserId, "the audit event must record the releasing user");

  // Re-releasing is idempotent: the payout is already PAID, so it is returned
  // unchanged and no second audit event is written.
  const again = expect(await attemptRelease(first.id), 200, "repeat release");
  assert.equal(again.status, "PAID");
  assert.equal(
    await app().prisma.auditEvent.count({ where: { entityType: "Payout", entityId: first.id, action: "payout.released" } }),
    1,
    "a repeated release must not write a second audit event",
  );

  // A closed booking can never release the remaining obligation.
  await app().prisma.booking.update({ where: { id: bookingId }, data: { status: "CANCELLED" } });
  const closed = await attemptRelease(second.id);
  assert.equal(closed.statusCode, 409, `a cancelled booking must not release a payout — ${closed.body}`);
  assert.equal(blockCode(closed), "PAYOUT_BOOKING_CLOSED");
});

test("the finance workstation shows the release block before an operator acts", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const { bookingId } = await createPaidPdiBooking(150);

  const finance = expect(await app().inject({ method: "GET", url: "/v1/admin/finance", headers: auth(adminToken) }), 200, "admin finance");
  const item = (finance.payouts.awaitingRelease.items as { bookingId: string; releasable: boolean; releaseBlockCode: string }[]).find(
    (p) => p.bookingId === bookingId,
  );
  assert.ok(item, "the pending payout must appear in the finance workstation");
  assert.equal(item.releasable, false, "a payout on a pending booking must be shown as not releasable");
  assert.equal(item.releaseBlockCode, "PAYOUT_BOOKING_NOT_DISPATCH_READY", "the workstation must surface the exact block code");

  await closeBooking(bookingId);
});

test("payout release requires the release permission", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const { bookingId, orderId } = await createPaidPdiBooking(180);
  await passPdi(orderId);
  const payout = await firstPendingPayout(bookingId);

  // A customer holds no payout:release permission and cannot release a payout.
  const fused = await app().inject({
    method: "POST",
    url: `/v1/payouts/${payout.id}/release`,
    headers: auth(customerToken),
    payload: { reason: "not my job" },
  });
  assert.equal(fused.statusCode, 403, "a caller without payout:release must be refused");

  const stored = await app().prisma.payout.findUniqueOrThrow({ where: { id: payout.id } });
  assert.equal(stored.status, "PENDING", "a refused release must not change the payout");

  await closeBooking(bookingId);
});
