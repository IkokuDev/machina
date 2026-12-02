import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { startE2EEnv, type E2EEnv } from "./helpers/e2e-env.js";

/**
 * Professional operator profiles regression suite (UX correction §5, §6, §7, §9).
 *
 * Proves that:
 *  - an operator can build a professional profile, add work history and submit
 *    credentials for verification;
 *  - publication is gated on verification (the §6 Draft → … → Published states);
 *  - the customer-safe directory view never leaks phone numbers, credential
 *    documents or admin-only notes (§5.4);
 *  - a rating is withheld until enough jobs make it meaningful (§5.1);
 *  - suspended operators and lapsed credentials are withheld from the directory.
 *
 * Self-contained: boots its own seeded database on its own port.
 */

const ADMIN_PHONE = "+2348000000001";

let envObj: E2EEnv | null = null;
let envError: Error | null = null;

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

// Unique, obviously-non-seed numbers so each run registers a fresh account.
let seq = 0;
function freshPhone(): string {
  seq += 1;
  return `+23491${String(Date.now()).slice(-6)}${String(seq).padStart(2, "0")}`;
}

/**
 * The OTP endpoints are rate-limited to 5/min per IP (a control we keep). Each
 * inject therefore presents a distinct client address and its own bucket.
 */
let ipSeq = 0;
function clientIp(): string {
  ipSeq += 1;
  return `10.77.${Math.floor(ipSeq / 250)}.${ipSeq % 250}`;
}

/** Register a brand-new operator account and return its access token. */
async function signupOperator(): Promise<string> {
  const phone = freshPhone();
  const otp = expect(
    await app().inject({ method: "POST", url: "/auth/request-otp", payload: { phone }, remoteAddress: clientIp() }),
    200,
    "request-otp",
  );
  const res = expect(
    await app().inject({
      method: "POST",
      url: "/auth/verify-otp",
      payload: { phone, code: otp.devCode, fullName: "Operator Test", intent: "OPERATOR" },
      remoteAddress: clientIp(),
    }),
    200,
    "verify-otp",
  );
  assert.ok(res.tokens?.accessToken, "operator sign-up must return a token");
  return res.tokens.accessToken as string;
}

/** Log in as the seeded super-admin (holds `supplier:verify`). */
async function adminToken(): Promise<string> {
  const otp = expect(
    await app().inject({ method: "POST", url: "/auth/request-otp", payload: { phone: ADMIN_PHONE }, remoteAddress: clientIp() }),
    200,
    "admin request-otp",
  );
  const res = expect(
    await app().inject({ method: "POST", url: "/auth/verify-otp", payload: { phone: ADMIN_PHONE, code: otp.devCode }, remoteAddress: clientIp() }),
    200,
    "admin verify-otp",
  );
  return res.tokens.accessToken as string;
}

let admin = "";

/** Create a DRAFT operator profile with a rate and full KYC, ready to submit. */
async function draftOperator(token: string, overrides: Record<string, unknown> = {}): Promise<string> {
  const created = expect(
    await app().inject({
      method: "POST",
      url: "/v1/onboarding/operators",
      headers: auth(token),
      payload: { fullName: "Bala Operator", dailyRateMinor: "12000000", classCodes: ["20T"], serviceAreaCodes: ["CENTRAL"], ...overrides },
    }),
    201,
    "create operator",
  );
  const operatorId = created.id as string;

  for (const type of ["HEAVY_EQUIPMENT_LICENCE", "GOVERNMENT_ID"]) {
    expect(
      await app().inject({
        method: "POST",
        url: `/v1/onboarding/operators/${operatorId}/credentials`,
        headers: auth(token),
        payload: { credentialType: type, number: "LIC-0001" },
      }),
      201,
      `credential ${type}`,
    );
  }
  return operatorId;
}

async function submit(token: string, operatorId: string) {
  return app().inject({ method: "POST", url: `/v1/onboarding/operators/${operatorId}/submit`, headers: auth(token) });
}

async function verify(operatorId: string, decision: "VERIFIED" | "REJECTED" | "SUSPENDED", extra: Record<string, unknown> = {}) {
  return app().inject({
    method: "POST",
    url: `/v1/supply/operators/${operatorId}/verify`,
    headers: auth(admin),
    payload: { decision, ...extra },
  });
}

async function publish(token: string, operatorId: string) {
  return app().inject({ method: "POST", url: `/v1/onboarding/operators/${operatorId}/publish`, headers: auth(token) });
}

async function getProfile(id: string): Promise<LightMyRequestResponse> {
  return app().inject({ method: "GET", url: `/v1/directory/operators/${id}` });
}

async function listOperatorIds(): Promise<string[]> {
  const res = expect(await app().inject({ method: "GET", url: "/v1/directory/operators" }), 200, "directory list");
  return (res.items as { id: string }[]).map((o) => o.id);
}

before(async () => {
  try {
    envObj = await startE2EEnv();
    admin = await adminToken();
  } catch (err) {
    envError = err as Error;
  }
});

after(async () => {
  await envObj?.stop();
});

test("an operator can build a professional profile and add work history", async () => {
  assert.ifError(envError);
  const token = await signupOperator();

  const created = expect(
    await app().inject({
      method: "POST",
      url: "/v1/onboarding/operators",
      headers: auth(token),
      payload: {
        fullName: "Ada Operator",
        headline: "Senior Excavator Operator — 20T/30T",
        summary: "Ten years on Abuja civil works, clean safety record.",
        yearsExperience: 10,
        languages: ["English", "Hausa"],
        availabilityStatus: "AVAILABLE",
        dailyRateMinor: "15000000",
        classCodes: ["20T", "30T"],
        serviceAreaCodes: ["CENTRAL"],
      },
    }),
    201,
    "create operator",
  );
  assert.equal(created.headline, "Senior Excavator Operator — 20T/30T");

  const exp = expect(
    await app().inject({
      method: "POST",
      url: `/v1/onboarding/operators/${created.id}/experience`,
      headers: auth(token),
      payload: { projectType: "Road construction", role: "Lead operator", machineClasses: ["20T"], description: "Cut and fill on the Airport Road extension." },
    }),
    201,
    "add experience",
  );
  assert.ok(exp.id, "experience entry is created");

  // The private workspace view echoes the structured entry back to its owner.
  const mine = expect(
    await app().inject({ method: "GET", url: `/v1/onboarding/operators`, headers: auth(token) }),
    200,
    "my operators",
  );
  const found = (mine.items as any[]).find((o) => o.id === created.id);
  assert.equal(found?.experiences?.length, 1, "experience surfaces on the owner's workspace view");
});

test("publication is gated on verification (§6 Draft → Verified → Published)", async () => {
  assert.ifError(envError);
  const token = await signupOperator();
  const operatorId = await draftOperator(token);

  // Not verified yet → publishing is refused.
  expect(await publish(token, operatorId), 409, "publish while still a draft");

  expect(await submit(token, operatorId), 200, "submit for verification");
  // Submitted but not yet verified → still refused.
  expect(await publish(token, operatorId), 409, "publish before verification");

  expect(await verify(operatorId, "VERIFIED"), 200, "staff verify");
  expect(await publish(token, operatorId), 200, "publish after verification");

  const row = await app().prisma.operatorProfile.findUniqueOrThrow({ where: { id: operatorId } });
  assert.equal(row.isPublic, true, "a verified, published operator is publicly visible");
  assert.ok(row.verifiedAt, "verification timestamp is recorded");
});

test("a suspended operator is withheld from the directory", async () => {
  assert.ifError(envError);
  const token = await signupOperator();
  const operatorId = await draftOperator(token);
  expect(await submit(token, operatorId), 200, "submit");
  expect(await verify(operatorId, "VERIFIED"), 200, "verify");
  expect(await publish(token, operatorId), 200, "publish");
  assert.ok((await listOperatorIds()).includes(operatorId), "appears while verified");

  expect(await verify(operatorId, "SUSPENDED", { reason: "Safety review" }), 200, "suspend");
  assert.ok(!(await listOperatorIds()).includes(operatorId), "a suspended operator drops out of the list");
  expect(await getProfile(operatorId), 404, "and its profile is no longer served");
});

test("an operator with a lapsed credential is withheld from the directory", async () => {
  assert.ifError(envError);
  const token = await signupOperator();
  const operatorId = await draftOperator(token);
  expect(await submit(token, operatorId), 200, "submit");
  expect(await verify(operatorId, "VERIFIED"), 200, "verify");
  expect(await publish(token, operatorId), 200, "publish");
  assert.ok((await listOperatorIds()).includes(operatorId), "appears while credentials are valid");

  // An expired credential arrives (e.g. a licence that lapsed after verification).
  await app().prisma.operatorCredential.create({
    data: {
      operatorProfileId: operatorId,
      credentialType: "MEDICAL_FITNESS",
      expiresAt: new Date(Date.now() - 86_400_000),
      status: "APPROVED",
    },
  });

  assert.ok(!(await listOperatorIds()).includes(operatorId), "a lapsed credential removes the operator from the list");
  assert.equal((await getProfile(operatorId)).statusCode, 404, "and its profile is withheld");
});

test("the customer-safe profile never leaks phone, credential documents or admin notes (§5.4)", async () => {
  assert.ifError(envError);
  const token = await signupOperator();
  const operatorId = await draftOperator(token, { headline: "Trusted operator", summary: "Safe and reliable." });
  expect(await submit(token, operatorId), 200, "submit");
  expect(await verify(operatorId, "VERIFIED", { adminNotes: "ID verified against NIN — internal only" }), 200, "verify");
  expect(await publish(token, operatorId), 200, "publish");

  const profile = expect(await getProfile(operatorId), 200, "public profile");

  // The operator's private phone number must never reach a customer.
  const row = await app().prisma.operatorProfile.findUniqueOrThrow({ where: { id: operatorId } });
  assert.equal(profile.phoneE164, undefined, "phone number is absent");
  assert.ok(!JSON.stringify(profile).includes(row.phoneE164), "the raw phone number is nowhere in the payload");

  // Admin-only verification notes stay private.
  assert.equal(profile.adminNotes, undefined, "admin notes are absent");
  assert.ok(!JSON.stringify(profile).includes("internal only"), "admin notes text is nowhere in the payload");

  // Credentials are summarised (type + verification), never exposed as documents.
  assert.ok(Array.isArray(profile.credentials) && profile.credentials.length === 2);
  for (const cred of profile.credentials) {
    assert.equal(cred.number, undefined, "credential number is not exposed");
    assert.equal(cred.assetId, undefined, "credential document is not exposed");
    assert.ok("credentialType" in cred && "verified" in cred && "expired" in cred, "only safe credential fields are returned");
  }

  // A profile view is recorded for the funnel (§8).
  const viewed = await app().prisma.analyticsEvent.findFirst({
    where: { event: "operator_profile_viewed", propertiesJson: { path: ["operatorProfileId"], equals: operatorId } },
  });
  assert.ok(viewed, "operator_profile_viewed is recorded on a profile view");
});

test("a rating is withheld until enough jobs make it meaningful (§5.1)", async () => {
  assert.ifError(envError);
  const token = await signupOperator();
  const operatorId = await draftOperator(token);
  expect(await submit(token, operatorId), 200, "submit");
  expect(await verify(operatorId, "VERIFIED"), 200, "verify");
  expect(await publish(token, operatorId), 200, "publish");

  // No completed jobs yet → an honest "New operator" label, not a zero score.
  let body = expect(await getProfile(operatorId), 200, "profile (fresh)");
  assert.equal(body.rating, null);
  assert.equal(body.ratingLabel, "New operator");

  // A couple of jobs is still not enough evidence.
  await app().prisma.operatorProfile.update({
    where: { id: operatorId },
    data: { completedJobs: 2, ratingCount: 2, ratingSum: 9 },
  });
  body = expect(await getProfile(operatorId), 200, "profile (2 jobs)");
  assert.equal(body.rating, null);
  assert.equal(body.ratingLabel, "Not yet rated");

  // Enough jobs → the published rating reflects the average.
  await app().prisma.operatorProfile.update({
    where: { id: operatorId },
    data: { completedJobs: 5, ratingCount: 5, ratingSum: 24 },
  });
  body = expect(await getProfile(operatorId), 200, "profile (5 jobs)");
  assert.equal(body.rating, 4.8, "rating is the rounded mean of prior reviews");
  assert.equal(body.ratingLabel, null);
  assert.equal(body.reviewCount, 5);
});

test("credential submission and profile completion are recorded for the funnel (§8)", async () => {
  assert.ifError(envError);
  const token = await signupOperator();
  const operatorId = await draftOperator(token);
  expect(await submit(token, operatorId), 200, "submit");

  for (const event of ["operator_credential_submitted", "operator_profile_completed"]) {
    const hit = await app().prisma.analyticsEvent.findFirst({
      where: { event, propertiesJson: { path: ["operatorProfileId"], equals: operatorId } },
    });
    assert.ok(hit, `${event} is recorded`);
  }
});
