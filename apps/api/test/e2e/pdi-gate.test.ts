import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { startE2EEnv, type E2EEnv } from "./helpers/e2e-env.js";

/**
 * Forced pre-delivery inspection + dispatch gate (brief §4).
 *
 * A `pdiRequired` flag on a booking is not, by itself, a safety control. These
 * tests lock the behaviour that makes it one: payment automatically raises the
 * inspection (idempotently), and a PDI-required booking can never reach
 * DISPATCH_READY until that inspection has passed — or been formally waived by
 * an authorised user, whose identity is recorded. They also prove the gate is
 * inert for bookings that policy does not require a PDI for.
 */

const CUSTOMER_PHONE = "+2348000000002";
const ADMIN_PHONE = "+2348000000001";

const MACHINE_ID = "machine_demo_cat320";
const OPERATOR_ID = "operator_demo_cat320";
const LOWBED_ID = "lowbed_demo_01";
const TECHNICIAN_ID = "technician_demo_01";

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
  const otpReq = await app().inject({ method: "POST", url: "/auth/request-otp", payload: { phone } });
  const otp = expect(otpReq, 200, "request-otp");
  assert.ok(otp.devCode, "OTP must be echoed in local/test environments");
  const verify = await app().inject({ method: "POST", url: "/auth/verify-otp", payload: { phone, code: otp.devCode } });
  return expect(verify, 200, "verify-otp").tokens.accessToken as string;
}

/**
 * Drive a quote through configuration → hold → booking → confirmation →
 * payment, returning the resulting booking id and its payment reference. The
 * exact customer journey the platform exposes — no shortcuts through the service
 * layer, so the gate is exercised through the same HTTP routes production uses.
 */
async function createPaidBooking(
  includePdi: boolean,
  startOffsetDays = 3,
): Promise<{ bookingId: string; paymentReference: string }> {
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
        ...(includePdi
          ? { includeLowbed: true, lowbedVehicleId: LOWBED_ID, includePdi: true, technicianProfileId: TECHNICIAN_ID }
          : {}),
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

  return { bookingId: booking.id, paymentReference: intent.reference };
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

test("payment auto-raises the required inspection, survives a webhook replay, and gates dispatch", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  customerToken = await login(CUSTOMER_PHONE);
  adminToken = await login(ADMIN_PHONE);
  const me = expect(await app().inject({ method: "GET", url: "/me", headers: auth(adminToken) }), 200, "read admin");
  adminUserId = me.id;

  const { bookingId, paymentReference } = await createPaidBooking(true);

  // --- Automatic forced creation -------------------------------------------
  const booking = await app().prisma.booking.findUniqueOrThrow({ where: { id: bookingId } });
  assert.equal(booking.pdiRequired, true, "an inspection-inclusive quote must mark the booking PDI-required");
  assert.equal(booking.status, "PDI_PENDING", "payment must move a PDI-required booking into PDI_PENDING");

  const raised = await app().prisma.pDIOrder.findMany({ where: { bookingId } });
  assert.equal(raised.length, 1, "payment must auto-raise exactly one inspection order");
  assert.equal(raised[0]?.status, "SCHEDULED");

  // --- Idempotency: a replayed webhook must not raise a second inspection ---
  const body = { event: "charge.success", data: { reference: paymentReference, status: "success", amount: 0, currency: "NGN" } };
  expect(await app().inject({ method: "POST", url: "/webhooks/paystack", payload: body }), 200, "first webhook");
  expect(await app().inject({ method: "POST", url: "/webhooks/paystack", payload: body }), 200, "replayed webhook");
  assert.equal(
    await app().prisma.pDIOrder.count({ where: { bookingId } }),
    1,
    "a replayed webhook must not create a duplicate inspection",
  );

  // --- The gate: the documented override hatch must not skip the PDI -------
  const overridden = await app().inject({
    method: "POST",
    url: `/v1/bookings/${bookingId}/override`,
    headers: auth(adminToken),
    payload: { toStatus: "DISPATCH_READY", reason: "attempt to skip the inspection" },
  });
  assert.equal(overridden.statusCode, 409, `override must be refused — ${overridden.body}`);

  const stillBlocked = await app().prisma.booking.findUniqueOrThrow({ where: { id: bookingId } });
  assert.equal(stillBlocked.status, "PDI_PENDING", "the booking must remain blocked without a cleared inspection");
});

test("an authorised waiver records the reviewer and unblocks dispatch", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const { bookingId } = await createPaidBooking(true, 30);

  const waived = expect(
    await app().inject({
      method: "POST",
      url: `/v1/bookings/${bookingId}/pdi/waive`,
      headers: auth(adminToken),
      payload: { reason: "customer supplied their own third-party inspection report" },
    }),
    200,
    "waive PDI",
  );
  assert.equal(waived.status, "WAIVED", "the inspection order must be marked WAIVED");
  assert.equal(waived.approvedById, adminUserId, "the approving user must be recorded on the waiver");
  assert.ok(waived.waiverReason, "the waiver reason must be recorded");

  const booking = await app().prisma.booking.findUniqueOrThrow({ where: { id: bookingId } });
  assert.equal(booking.status, "DISPATCH_READY", "a recorded waiver must release the booking to dispatch");

  const audit = await app().prisma.auditEvent.findFirst({
    where: { entityType: "PDIOrder", entityId: waived.id, action: "pdi.waived" },
  });
  assert.ok(audit, "a waiver must leave an audit event");
  assert.equal(audit?.actorUserId, adminUserId, "the audit event must record who waived it");
});

test("a failed inspection blocks dispatch and cannot be overridden", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const { bookingId } = await createPaidBooking(true, 90);

  const order = await app().prisma.pDIOrder.findFirstOrThrow({ where: { bookingId } });

  // A single failed checklist item must fail the whole inspection.
  const submitted = expect(
    await app().inject({
      method: "POST",
      url: `/v1/pdi/${order.id}/submit`,
      headers: auth(adminToken),
      payload: {
        summary: "hydraulic leak on the boom — not fit to hire",
        items: [{ code: "HYDRAULICS", label: "Hydraulic system leak-free", passed: false, note: "visible leak" }],
      },
    }),
    200,
    "submit failing PDI",
  );
  assert.equal(submitted.status, "FAILED", "a checklist with a failed item must mark the inspection FAILED");

  const failedBooking = await app().prisma.booking.findUniqueOrThrow({ where: { id: bookingId } });
  assert.equal(failedBooking.status, "PDI_FAILED", "a failed inspection must move the booking into PDI_FAILED");

  // --- The gate: a failed inspection cannot be waved through to dispatch ----
  const overridden = await app().inject({
    method: "POST",
    url: `/v1/bookings/${bookingId}/override`,
    headers: auth(adminToken),
    payload: { toStatus: "DISPATCH_READY", reason: "attempt to dispatch after a failed inspection" },
  });
  assert.equal(overridden.statusCode, 409, `override must be refused after a failed inspection — ${overridden.body}`);

  const stillBlocked = await app().prisma.booking.findUniqueOrThrow({ where: { id: bookingId } });
  assert.equal(stillBlocked.status, "PDI_FAILED", "the booking must remain PDI_FAILED after a failed inspection");
});

test("a booking that does not require an inspection is not gated", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const { bookingId } = await createPaidBooking(false, 60);

  // Force the exact precondition under test: a settled booking whose policy does
  // not require an inspection. The gate must be inert for it.
  await app().prisma.booking.update({ where: { id: bookingId }, data: { pdiRequired: false, status: "PAID" } });

  const overridden = expect(
    await app().inject({
      method: "POST",
      url: `/v1/bookings/${bookingId}/override`,
      headers: auth(adminToken),
      payload: { toStatus: "DISPATCH_READY", reason: "no inspection required for this booking" },
    }),
    200,
    "override without a PDI requirement",
  );
  assert.equal(overridden.status, "DISPATCH_READY", "a non-PDI booking must reach dispatch without an inspection");
});
