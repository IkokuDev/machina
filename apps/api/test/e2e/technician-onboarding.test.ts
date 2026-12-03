import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { startE2EEnv, type E2EEnv } from "./helpers/e2e-env.js";

/**
 * PDI technician onboarding, verification and selection enforcement
 * (pilot hardening, Parts 2–4).
 *
 * Proves the whole self-service journey — sign up as a technician, create a
 * DRAFT profile, add a credential, submit for review, and be verified by
 * operations — and that a technician is only selectable once the *server*
 * confirms every condition. Unverified, suspended, credential-expired,
 * unknown and already-committed technicians are all refused at assignment
 * time, whatever the caller's UI might have offered.
 */

const CUSTOMER_PHONE = "+2348000000002";
const ADMIN_PHONE = "+2348000000001";

const MACHINE_ID = "machine_demo_cat320";
const OPERATOR_ID = "operator_demo_cat320";
const LOWBED_ID = "lowbed_demo_01";
// A verified, seeded technician who can be configured onto a normal booking.
const SEEDED_TECHNICIAN_ID = "technician_demo_01";

// A brand-new technician account phone (holds no profile until self-onboarded).
const NEW_TECH_PHONE = "+2348000000071";

let envObj: E2EEnv | null = null;
let envError: Error | null = null;

let customerToken = "";
let adminToken = "";
let newTechToken = "";
let newTechUserId = "";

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

async function login(phone: string, intent?: string): Promise<string> {
  const otp = expect(
    await app().inject({ method: "POST", url: "/auth/request-otp", payload: { phone } }),
    200,
    "request-otp",
  );
  assert.ok(otp.devCode, "OTP must be echoed in local/test environments");
  const verify = expect(
    await app().inject({
      method: "POST",
      url: "/auth/verify-otp",
      payload: { phone, code: otp.devCode, ...(intent ? { intent } : {}) },
    }),
    200,
    "verify-otp",
  );
  return verify.tokens.accessToken as string;
}

async function userIdFor(token: string): Promise<string> {
  const me = expect(await app().inject({ method: "GET", url: "/me", headers: auth(token) }), 200, "read /me");
  return me.id as string;
}

/**
 * Drive the full customer journey (quote → hold → booking → participants →
 * payment) and return the resulting booking id. `technicianProfileId` is
 * configured on the quote when `includePdi` is true.
 */
async function createPaidBooking(
  opts: { includePdi: boolean; startOffsetDays: number; technicianProfileId?: string },
): Promise<string> {
  const quote = expect(
    await app().inject({ method: "POST", url: "/v1/quotes", headers: auth(customerToken), payload: {} }),
    201,
    "create quote",
  );
  const startAt = new Date(Date.now() + opts.startOffsetDays * 86_400_000);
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
        ...(opts.includePdi
          ? {
              includeLowbed: true,
              lowbedVehicleId: LOWBED_ID,
              includePdi: true,
              technicianProfileId: opts.technicianProfileId ?? SEEDED_TECHNICIAN_ID,
            }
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
    await app().inject({ method: "POST", url: `/v1/bookings/${booking.id}/payment-intent`, headers: auth(customerToken), payload: {} }),
    201,
    "create payment intent",
  );
  expect(
    await app().inject({ method: "POST", url: `/v1/payments/intents/${intent.id}/verify`, headers: auth(customerToken), payload: {} }),
    200,
    "verify payment",
  );
  return booking.id as string;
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

test("a PDI technician self-onboards, is verified by operations, and is only then assignable", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  customerToken = await login(CUSTOMER_PHONE);
  adminToken = await login(ADMIN_PHONE);

  // --- Signup intent routes the account to the technician path -------------
  newTechToken = await login(NEW_TECH_PHONE, "PDI_TECHNICIAN");
  newTechUserId = await userIdFor(newTechToken);
  const me = expect(await app().inject({ method: "GET", url: "/me", headers: auth(newTechToken) }), 200, "read technician /me");
  assert.ok(me.roles.includes("PDI_TECHNICIAN"), "the signup intent must grant the PDI_TECHNICIAN role");
  assert.ok(me.permissions.includes("onboarding:self"), "the technician must be able to self-onboard");
  assert.ok(me.permissions.includes("pdi:read"), "the technician must be able to read their inspections");

  // --- No profile is auto-created ("not selectable merely because the account was created")
  const beforeCreate = expect(
    await app().inject({ method: "GET", url: "/v1/onboarding/technicians", headers: auth(newTechToken) }),
    200,
    "list technicians before onboarding",
  );
  assert.equal(beforeCreate.items.length, 0, "signing up must not create a technician profile");

  // --- A DRAFT profile that will be used for the negative eligibility tests
  const draft = expect(
    await app().inject({
      method: "POST",
      url: "/v1/onboarding/technicians",
      headers: auth(newTechToken),
      payload: { fullName: "Draft Technician", serviceAreaCodes: ["IDU"] },
    }),
    201,
    "create draft technician",
  );
  assert.equal(draft.status, "DRAFT", "a self-created technician profile starts in DRAFT");

  // --- A second profile that goes all the way through review ----------------
  const tech = expect(
    await app().inject({
      method: "POST",
      url: "/v1/onboarding/technicians",
      headers: auth(newTechToken),
      payload: { fullName: "Grace Verified", pdiFeeMinor: "3500000", serviceAreaCodes: ["IDU"] },
    }),
    201,
    "create technician profile",
  );

  // Submitting without the required KYC credential is refused.
  const earlySubmit = await app().inject({
    method: "POST",
    url: `/v1/onboarding/technicians/${tech.id}/submit`,
    headers: auth(newTechToken),
  });
  assert.equal(earlySubmit.statusCode, 409, `submit without KYC must be refused — ${earlySubmit.body}`);
  assert.ok(
    (earlySubmit.json().error.details?.missing ?? []).includes("TECHNICIAN_CERTIFICATION"),
    "the response must name the missing required credential",
  );

  // A credential of an unknown type is refused; a real one is accepted.
  const badCredential = await app().inject({
    method: "POST",
    url: `/v1/onboarding/technicians/${tech.id}/credentials`,
    headers: auth(newTechToken),
    payload: { credentialType: "NOT_A_REAL_TYPE" },
  });
  assert.equal(badCredential.statusCode, 400, "an unknown credential type must be refused");

  const credential = expect(
    await app().inject({
      method: "POST",
      url: `/v1/onboarding/technicians/${tech.id}/credentials`,
      headers: auth(newTechToken),
      payload: { credentialType: "TECHNICIAN_CERTIFICATION", number: "TC-001", issuedBy: "Council of Engineers" },
    }),
    201,
    "add credential",
  );
  assert.equal(credential.status, "PENDING", "a self-submitted credential starts PENDING review");

  const submitted = expect(
    await app().inject({
      method: "POST",
      url: `/v1/onboarding/technicians/${tech.id}/submit`,
      headers: auth(newTechToken),
    }),
    200,
    "submit technician",
  );
  assert.equal(submitted.status, "PENDING_VERIFICATION", "submitting moves the profile to PENDING_VERIFICATION");

  // --- Operations verifies the technician ----------------------------------
  const verified = expect(
    await app().inject({
      method: "POST",
      url: `/v1/supply/technicians/${tech.id}/verify`,
      headers: auth(adminToken),
      payload: { decision: "VERIFIED" },
    }),
    200,
    "verify technician",
  );
  assert.equal(verified.status, "VERIFIED", "an operations decision must publish the technician");

  const decisionAudit = await app().prisma.auditEvent.findFirst({
    where: { entityType: "TechnicianProfile", entityId: tech.id, action: "technician.verification_decided" },
  });
  assert.ok(decisionAudit, "the verification decision must be audited");
  assert.equal(decisionAudit?.actorUserId, await userIdFor(adminToken), "the audit must record the reviewing user");

  // --- The technician workspace is server-scoped to the caller's own profiles
  const customerWorkspace = expect(
    await app().inject({ method: "GET", url: "/v1/pdi/assigned", headers: auth(customerToken) }),
    200,
    "customer workspace",
  );
  assert.equal(customerWorkspace.items.length, 0, "a customer with no technician profile must see no assigned inspections");

  // Hand the DRAFT technician id to the eligibility test via the DB lookup.
  const draftRow = await app().prisma.technicianProfile.findFirstOrThrow({ where: { userId: newTechUserId, status: "DRAFT" } });
  assert.equal(draftRow.id, draft.id);
});

test("operations review the technician queue; a non-staff caller cannot", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  // A customer must not be able to read the technician review queue.
  const forbidden = await app().inject({ method: "GET", url: "/v1/supply/technicians", headers: auth(customerToken) });
  assert.equal(forbidden.statusCode, 403, `a customer must not read the technician queue — ${forbidden.body}`);

  // The queue lists by status and carries the credentials operations must review.
  const draftQueue = expect(
    await app().inject({ method: "GET", url: "/v1/supply/technicians?status=DRAFT", headers: auth(adminToken) }),
    200,
    "list draft technicians",
  );
  const draft = draftQueue.items.find((x: { fullName: string }) => x.fullName === "Draft Technician");
  assert.ok(draft, "the draft technician must appear in the draft queue");
  assert.ok(Array.isArray(draft.serviceAreas), "the queue row must include service areas");

  const verifiedQueue = expect(
    await app().inject({ method: "GET", url: "/v1/supply/technicians?status=VERIFIED", headers: auth(adminToken) }),
    200,
    "list verified technicians",
  );
  const grace = verifiedQueue.items.find((x: { fullName: string }) => x.fullName === "Grace Verified");
  assert.ok(grace, "the verified technician must appear in the verified queue");
  assert.ok(
    grace.credentials.some((c: { credentialType: string }) => c.credentialType === "TECHNICIAN_CERTIFICATION"),
    "the queue row must include the technician's credentials",
  );

  // Suspension removes the technician from selectable inventory but keeps history.
  expect(
    await app().inject({
      method: "POST",
      url: `/v1/supply/technicians/${grace.id}/verify`,
      headers: auth(adminToken),
      payload: { decision: "SUSPENDED", reason: "credential under re-review" },
    }),
    200,
    "suspend technician",
  );
  const suspendedQueue = expect(
    await app().inject({ method: "GET", url: "/v1/supply/technicians?status=SUSPENDED", headers: auth(adminToken) }),
    200,
    "list suspended technicians",
  );
  assert.ok(
    suspendedQueue.items.some((x: { id: string }) => x.id === grace.id),
    "a suspended technician is still listed (history preserved) but not selectable",
  );

  // Reinstate so the technician inventory is left in a clean, verified state.
  expect(
    await app().inject({
      method: "POST",
      url: `/v1/supply/technicians/${grace.id}/verify`,
      headers: auth(adminToken),
      payload: { decision: "VERIFIED" },
    }),
    200,
    "reinstate technician",
  );
});

test("an unverified, unknown or credential-expired technician cannot be assigned", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const draft = await app().prisma.technicianProfile.findFirstOrThrow({ where: { userId: newTechUserId, status: "DRAFT" } });

  // --- Unverified (DRAFT) technician ---------------------------------------
  const b1 = await createPaidBooking({ includePdi: true, startOffsetDays: 210 });
  const unverified = await app().inject({
    method: "POST",
    url: `/v1/bookings/${b1}/pdi`,
    headers: auth(adminToken),
    payload: { technicianProfileId: draft.id },
  });
  assert.equal(unverified.statusCode, 409, `an unverified technician must not be assigned — ${unverified.body}`);
  assert.equal(unverified.json().error.details.code, "TECHNICIAN_NOT_ELIGIBLE");
  assert.ok(
    (unverified.json().error.details.issues ?? []).some((i: { code: string }) => i.code === "TECHNICIAN_NOT_VERIFIED"),
    "the refusal must cite the unverified profile",
  );

  // --- Unknown technician ---------------------------------------------------
  const unknown = await app().inject({
    method: "POST",
    url: `/v1/bookings/${b1}/pdi`,
    headers: auth(adminToken),
    payload: { technicianProfileId: "technician_does_not_exist" },
  });
  assert.equal(unknown.statusCode, 409, `an unknown technician must not be assigned — ${unknown.body}`);
  assert.ok(
    (unknown.json().error.details.issues ?? []).some((i: { code: string }) => i.code === "TECHNICIAN_NOT_FOUND"),
    "the refusal must cite the missing profile",
  );

  // --- Expired required credential -----------------------------------------
  // The booking is created first (while the technician still holds a valid
  // credential), then the credential lapses. The assignment gate must refuse.
  const b2 = await createPaidBooking({ includePdi: true, startOffsetDays: 220 });
  const expired = await app().prisma.technicianCredential.create({
    data: {
      technicianProfileId: SEEDED_TECHNICIAN_ID,
      credentialType: "TECHNICIAN_CERTIFICATION",
      status: "PENDING",
      expiresAt: new Date(Date.now() - 86_400_000),
    },
  });
  try {
    const expiredAttempt = await app().inject({
      method: "POST",
      url: `/v1/bookings/${b2}/pdi`,
      headers: auth(adminToken),
      payload: { technicianProfileId: SEEDED_TECHNICIAN_ID },
    });
    assert.equal(expiredAttempt.statusCode, 409, `a credential-expired technician must not be assigned — ${expiredAttempt.body}`);
    assert.ok(
      (expiredAttempt.json().error.details.issues ?? []).some((i: { code: string }) => i.code === "TECHNICIAN_CREDENTIAL_EXPIRED"),
      "the refusal must cite the expired credential",
    );
  } finally {
    await app().prisma.technicianCredential.delete({ where: { id: expired.id } });
  }
});

test("a suspended technician and an already-committed technician cannot be assigned", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  // --- Suspended technician -------------------------------------------------
  const b1 = await createPaidBooking({ includePdi: true, startOffsetDays: 310 });
  await app().prisma.technicianProfile.update({ where: { id: SEEDED_TECHNICIAN_ID }, data: { status: "SUSPENDED" } });
  try {
    const suspended = await app().inject({
      method: "POST",
      url: `/v1/bookings/${b1}/pdi`,
      headers: auth(adminToken),
      payload: { technicianProfileId: SEEDED_TECHNICIAN_ID },
    });
    assert.equal(suspended.statusCode, 409, `a suspended technician must not be assigned — ${suspended.body}`);
    assert.ok(
      (suspended.json().error.details.issues ?? []).some((i: { code: string }) => i.code === "TECHNICIAN_NOT_VERIFIED"),
      "the refusal must cite the suspended profile",
    );
  } finally {
    await app().prisma.technicianProfile.update({ where: { id: SEEDED_TECHNICIAN_ID }, data: { status: "VERIFIED" } });
  }

  // --- Already committed to an overlapping booking -------------------------
  // Booking A occupies the technician for its window.
  const bookingA = await createPaidBooking({ includePdi: true, startOffsetDays: 400 });
  const rowA = await app().prisma.booking.findUniqueOrThrow({ where: { id: bookingA } });

  // Booking B is created away from A, then moved onto A's window and pointed at
  // the same technician, so the exact "already committed" precondition exists
  // without the hold check having blocked construction.
  const bookingB = await createPaidBooking({ includePdi: false, startOffsetDays: 500 });
  await app().prisma.booking.update({
    where: { id: bookingB },
    data: {
      technicianProfileId: SEEDED_TECHNICIAN_ID,
      status: "PAID",
      startAt: rowA.startAt,
      endAt: rowA.endAt,
    },
  });

  const committed = await app().inject({
    method: "POST",
    url: `/v1/bookings/${bookingB}/pdi`,
    headers: auth(adminToken),
    payload: { technicianProfileId: SEEDED_TECHNICIAN_ID },
  });
  assert.equal(committed.statusCode, 409, `an already-committed technician must not be assigned — ${committed.body}`);
  assert.ok(
    (committed.json().error.details.issues ?? []).some((i: { code: string }) => i.code === "TECHNICIAN_UNAVAILABLE"),
    "the refusal must cite the existing assignment",
  );
});
