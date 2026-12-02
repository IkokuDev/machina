import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { startE2EEnv, type E2EEnv } from "./helpers/e2e-env.js";

/**
 * Technician-facing pre-delivery inspection (pilot hardening, Parts 2 & 3).
 *
 * Proves the assigned technician has a working, server-authorised path through
 * the whole inspection — see the assignment, open it, accept/start it, upload
 * evidence, submit the checklist, and read the result — and that nobody else can
 * do any of it. The accept step (`SCHEDULED → IN_PROGRESS`) is idempotent and
 * leaves exactly one audit event behind.
 */

const CUSTOMER_PHONE = "+2348000000002";
const ADMIN_PHONE = "+2348000000001";
// The seeded technician profile `technician_demo_01` (Grace Okoro) carries this
// phone but no linked user; the test links the signed-in user to the profile.
const TECHNICIAN_PHONE = "+2348000000011";
// A second PDI-technician user with no profile — the "unassigned technician".
const UNASSIGNED_TECH_PHONE = "+2348000000099";

const MACHINE_ID = "machine_demo_cat320";
const OPERATOR_ID = "operator_demo_cat320";
const LOWBED_ID = "lowbed_demo_01";
const TECHNICIAN_PROFILE_ID = "technician_demo_01";

let envObj: E2EEnv | null = null;
let envError: Error | null = null;

let customerToken = "";
let adminToken = "";
let technicianToken = "";
let technicianUserId = "";
let unassignedTechToken = "";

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

async function userIdFor(token: string): Promise<string> {
  const me = expect(await app().inject({ method: "GET", url: "/me", headers: auth(token) }), 200, "read /me");
  return me.id as string;
}

/** Grant the PDI_TECHNICIAN role directly (the seed does the same for its staff). */
async function grantTechnicianRole(userId: string) {
  await app().prisma.roleAssignment.create({ data: { userId, organisationId: null, role: "PDI_TECHNICIAN" } });
}

/** A paid, PDI-required booking with a technician-assigned inspection order. */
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
    await app().inject({ method: "POST", url: `/v1/bookings/${booking.id}/payment-intent`, headers: auth(customerToken), payload: {} }),
    201,
    "create payment intent",
  );
  expect(
    await app().inject({ method: "POST", url: `/v1/payments/intents/${intent.id}/verify`, headers: auth(customerToken), payload: {} }),
    200,
    "verify payment",
  );

  const order = await app().prisma.pDIOrder.findFirstOrThrow({ where: { bookingId: booking.id } });
  assert.equal(order.technicianProfileId, TECHNICIAN_PROFILE_ID, "the inspection must be assigned to the configured technician");
  return { bookingId: booking.id, orderId: order.id };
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

test("the assigned technician accepts, uploads evidence and submits a passing inspection", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  customerToken = await login(CUSTOMER_PHONE);
  adminToken = await login(ADMIN_PHONE);
  technicianToken = await login(TECHNICIAN_PHONE);
  technicianUserId = await userIdFor(technicianToken);
  await grantTechnicianRole(technicianUserId);
  await app().prisma.technicianProfile.update({
    where: { id: TECHNICIAN_PROFILE_ID },
    data: { userId: technicianUserId },
  });

  unassignedTechToken = await login(UNASSIGNED_TECH_PHONE);
  await grantTechnicianRole(await userIdFor(unassignedTechToken));

  const { bookingId, orderId } = await createPaidPdiBooking(3);

  // --- The technician sees the assignment -----------------------------------
  const assigned = expect(
    await app().inject({ method: "GET", url: "/v1/pdi/assigned", headers: auth(technicianToken) }),
    200,
    "list assigned inspections",
  );
  assert.ok(assigned.items.some((o: { id: string }) => o.id === orderId), "the assignment must appear in the technician's list");

  // --- Opening the deep-linked inspection shows the booking context + checklist
  const detail = expect(
    await app().inject({ method: "GET", url: `/v1/pdi/${orderId}`, headers: auth(technicianToken) }),
    200,
    "open inspection",
  );
  assert.equal(detail.status, "SCHEDULED");
  assert.ok(detail.booking.reference, "the inspection must carry its booking reference");
  assert.ok(detail.booking.machine?.title, "the inspection must carry a machine summary");
  assert.ok(Array.isArray(detail.checklist), "the inspection must expose its checklist structure");

  // --- Accept / start (SCHEDULED → IN_PROGRESS) -----------------------------
  const accepted = expect(
    await app().inject({ method: "POST", url: `/v1/pdi/${orderId}/accept`, headers: auth(technicianToken) }),
    200,
    "accept inspection",
  );
  assert.equal(accepted.status, "IN_PROGRESS");
  assert.ok(accepted.startedAt, "accepting the inspection must stamp startedAt");

  const started = await app().prisma.pDIOrder.findUniqueOrThrow({ where: { id: orderId } });
  assert.equal(started.status, "IN_PROGRESS");

  const startedEvents = await app().prisma.auditEvent.findMany({
    where: { entityType: "PDIOrder", entityId: orderId, action: "pdi.started" },
  });
  assert.equal(startedEvents.length, 1, "accepting must write exactly one pdi.started audit event");
  assert.equal(startedEvents[0]?.actorUserId, technicianUserId, "the audit event must record the acting technician");

  // --- Idempotency: repeating accept changes nothing -------------------------
  const acceptedAgain = expect(
    await app().inject({ method: "POST", url: `/v1/pdi/${orderId}/accept`, headers: auth(technicianToken) }),
    200,
    "repeat accept",
  );
  assert.equal(acceptedAgain.status, "IN_PROGRESS");
  assert.equal(acceptedAgain.startedAt, accepted.startedAt, "a repeated accept must not rewrite startedAt");
  assert.equal(
    await app().prisma.auditEvent.count({ where: { entityType: "PDIOrder", entityId: orderId, action: "pdi.started" } }),
    1,
    "a repeated accept must not write a second audit event",
  );

  // --- Evidence upload (the technician holds onboarding:self) ---------------
  const asset = expect(
    await app().inject({
      method: "POST",
      url: "/v1/assets",
      headers: auth(technicianToken),
      payload: {
        kind: "PHOTO",
        fileName: "boom.png",
        mimeType: "image/png",
        dataBase64: Buffer.from("fake-png-bytes").toString("base64"),
      },
    }),
    201,
    "upload evidence",
  );
  assert.ok(asset.id, "the evidence upload must return an asset id");

  // --- Submit the checklist from IN_PROGRESS ---------------------------------
  const submitted = expect(
    await app().inject({
      method: "POST",
      url: `/v1/pdi/${orderId}/submit`,
      headers: auth(technicianToken),
      payload: {
        summary: "All checks passed in the yard.",
        items: [
          { code: "HYDRAULICS", label: "Hydraulic system leak-free", passed: true, note: "dry", assetId: asset.id },
          { code: "UNDERCARRIAGE", label: "Undercarriage", passed: true },
        ],
      },
    }),
    200,
    "submit inspection",
  );
  assert.equal(submitted.status, "PASSED", "an all-pass checklist must mark the inspection PASSED");

  const booking = await app().prisma.booking.findUniqueOrThrow({ where: { id: bookingId } });
  assert.equal(booking.status, "DISPATCH_READY", "a passed inspection must release the booking to dispatch");

  // --- A completed inspection can no longer be accepted ---------------------
  const reAccept = await app().inject({ method: "POST", url: `/v1/pdi/${orderId}/accept`, headers: auth(technicianToken) });
  assert.equal(reAccept.statusCode, 409, `a completed inspection must not be acceptable — ${reAccept.body}`);
  assert.equal(reAccept.json().error.details.code, "PDI_NOT_ACCEPTABLE");
});

test("an unassigned technician and a non-technician cannot accept the inspection", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const { orderId } = await createPaidPdiBooking(120);

  // An unassigned technician holds pdi:submit but is not this inspection's technician.
  const unassignedRead = await app().inject({ method: "GET", url: `/v1/pdi/${orderId}`, headers: auth(unassignedTechToken) });
  assert.equal(unassignedRead.statusCode, 403, "an unassigned technician must not read the inspection");

  const unassignedAccept = await app().inject({
    method: "POST",
    url: `/v1/pdi/${orderId}/accept`,
    headers: auth(unassignedTechToken),
  });
  assert.equal(unassignedAccept.statusCode, 403, "an unassigned technician must not accept the inspection");

  // The booking's own customer may read it, but holds no pdi:submit permission.
  const customerRead = await app().inject({ method: "GET", url: `/v1/pdi/${orderId}`, headers: auth(customerToken) });
  assert.equal(customerRead.statusCode, 200, "the booking's customer may read their own inspection");

  const customerAccept = await app().inject({ method: "POST", url: `/v1/pdi/${orderId}/accept`, headers: auth(customerToken) });
  assert.equal(customerAccept.statusCode, 403, "a non-technician must not accept the inspection");

  const order = await app().prisma.pDIOrder.findUniqueOrThrow({ where: { id: orderId } });
  assert.equal(order.status, "SCHEDULED", "a rejected accept must leave the inspection scheduled");
});

test("an inspection on a cancelled booking can no longer be started", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const { bookingId, orderId } = await createPaidPdiBooking(150);

  // Force the exact precondition: the booking was cancelled after the inspection
  // was raised. The accept path must refuse rather than start a dead inspection.
  await app().prisma.booking.update({ where: { id: bookingId }, data: { status: "CANCELLED" } });

  const res = await app().inject({ method: "POST", url: `/v1/pdi/${orderId}/accept`, headers: auth(technicianToken) });
  assert.equal(res.statusCode, 409, `a cancelled booking's inspection must not be startable — ${res.body}`);
  assert.equal(res.json().error.details.code, "PDI_BOOKING_CLOSED");

  const order = await app().prisma.pDIOrder.findUniqueOrThrow({ where: { id: orderId } });
  assert.equal(order.status, "SCHEDULED", "the inspection must remain untouched");
});

test("a role without pdi:read cannot reach the technician workspace", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  // A fresh supplier sign-up becomes a MACHINE_OWNER, which holds no pdi:read.
  const phone = "+2348000000098";
  const otp = expect(await app().inject({ method: "POST", url: "/auth/request-otp", payload: { phone } }), 200, "request-otp");
  const verify = expect(
    await app().inject({ method: "POST", url: "/auth/verify-otp", payload: { phone, code: otp.devCode, intent: "SUPPLIER" } }),
    200,
    "verify-otp",
  );
  const strangerToken = verify.tokens.accessToken as string;

  const res = await app().inject({ method: "GET", url: "/v1/pdi/assigned", headers: auth(strangerToken) });
  assert.equal(res.statusCode, 403, "a role without pdi:read must not read the technician workspace");
});
