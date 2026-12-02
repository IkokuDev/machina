import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { startE2EEnv, type E2EEnv } from "./helpers/e2e-env.js";

/**
 * Document-expiry alerting (pilot hardening, Parts 5 #7 & #8).
 *
 * Expiring and expired supplier/operator documents must surface to operations
 * before they can compromise a booking. A durable recurring sweep finds them,
 * writes one append-only operational event per (document, warning window), and
 * feeds the command centre — without ever exposing the document's number or
 * contents.
 */

const CUSTOMER_PHONE = "+2348000000002";
const ADMIN_PHONE = "+2348000000001";
const OPERATOR_PROFILE_ID = "operator_demo_cat320";

const SECRET_MACHINE_OWNER_NUMBER = "SECRET-CAC-999";
const SECRET_TAX_NUMBER = "SECRET-TIN-888";
const SECRET_LICENCE_NUMBER = "SECRET-LIC-777";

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

const DAY_MS = 86_400_000;

/** Run the durable document-expiry sweep the way the worker does. */
async function runExpirySweep() {
  await app().jobs.enqueue({ type: "sweep.document_expiry", idempotencyKey: `e2e-expiry-${Date.now()}` });
  await app().jobs.runOnce();
}

async function alertsFor(entityId: string): Promise<number> {
  return app().prisma.auditEvent.count({ where: { action: "document.expiry_alerted", entityId } });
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

test("expiring and expired documents surface to operations and raise one operational event each", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  customerToken = await login(CUSTOMER_PHONE);
  adminToken = await login(ADMIN_PHONE);

  const supplier = await app().prisma.supplierProfile.findFirstOrThrow({
    where: { displayName: "Demo Machinery Rentals" },
  });
  const now = Date.now();

  // Three expiry sources: an approved certificate inside the 30-day window, an
  // already-expired clearance, and an operator credential inside 7 days.
  const expiringDoc = await app().prisma.complianceDocument.create({
    data: {
      supplierProfileId: supplier.id,
      docCode: "CAC_CERTIFICATE",
      number: SECRET_MACHINE_OWNER_NUMBER,
      expiresAt: new Date(now + 20 * DAY_MS),
      status: "APPROVED",
    },
  });
  const expiredDoc = await app().prisma.complianceDocument.create({
    data: {
      supplierProfileId: supplier.id,
      docCode: "TAX_CLEARANCE",
      number: SECRET_TAX_NUMBER,
      expiresAt: new Date(now - 5 * DAY_MS),
      status: "APPROVED",
    },
  });
  const credential = await app().prisma.operatorCredential.create({
    data: {
      operatorProfileId: OPERATOR_PROFILE_ID,
      credentialType: "HEAVY_EQUIPMENT_LICENCE",
      number: SECRET_LICENCE_NUMBER,
      expiresAt: new Date(now + 5 * DAY_MS),
      status: "APPROVED",
    },
  });

  await runExpirySweep();

  // One append-only operational event per document, carrying the window only.
  assert.equal(await alertsFor(expiringDoc.id), 1, "the 20-day document must raise one alert");
  assert.equal(await alertsFor(expiredDoc.id), 1, "the expired document must raise one alert");
  assert.equal(await alertsFor(credential.id), 1, "the 5-day operator credential must raise one alert");

  const expiredAlert = await app().prisma.auditEvent.findFirstOrThrow({
    where: { action: "document.expiry_alerted", entityId: expiredDoc.id },
  });
  assert.equal((expiredAlert.afterJson as { window?: string }).window, "EXPIRED", "an expired document must be classified EXPIRED");
  assert.equal(expiredAlert.sourceChannel, "SYSTEM", "the alert must be recorded as a system event");

  // --- The operational signal (command centre) ------------------------------
  const overview = expect(await app().inject({ method: "GET", url: "/v1/admin/overview", headers: auth(adminToken) }), 200, "admin overview");
  const count = (overview.exceptions as { kind: string; count: number }[]).find((e) => e.kind === "document_expiring");
  assert.ok(count, "the command centre must expose a document_expiring exception kind");
  assert.ok(count!.count >= 3, `the document_expiring count must include the new documents — got ${count!.count}`);

  const queue = expect(
    await app().inject({ method: "GET", url: "/v1/admin/exceptions?kind=document_expiring&limit=100", headers: auth(adminToken) }),
    200,
    "admin exceptions",
  );
  const rows = (queue.items as { kind: string; entityId: string; detail: string }[]).filter(
    (r) => r.kind === "document_expiring",
  );
  const ids = rows.map((r) => r.entityId);
  assert.ok(ids.includes(expiringDoc.id), "the expiring document must appear in the operations queue");
  assert.ok(ids.includes(expiredDoc.id), "the expired document must appear in the operations queue");
  assert.ok(ids.includes(credential.id), "the expiring operator credential must appear in the operations queue");

  // No document number or contents may leak into the operational signal.
  assert.ok(
    !queue.items.some((r: { detail: string | null }) => (r.detail ?? "").includes(SECRET_MACHINE_OWNER_NUMBER)),
    "the queue must not expose a document number",
  );
  assert.ok(!queue.items.some((r: { detail: string | null }) => (r.detail ?? "").includes(SECRET_TAX_NUMBER)), "no tax number may leak");
  assert.ok(!queue.items.some((r: { detail: string | null }) => (r.detail ?? "").includes(SECRET_LICENCE_NUMBER)), "no licence number may leak");

  // --- Idempotency: a second sweep must not re-alert the same documents ------
  await runExpirySweep();
  assert.equal(await alertsFor(expiringDoc.id), 1, "a repeat sweep must not duplicate the expiring-document alert");
  assert.equal(await alertsFor(expiredDoc.id), 1, "a repeat sweep must not duplicate the expired-document alert");
  assert.equal(await alertsFor(credential.id), 1, "a repeat sweep must not duplicate the credential alert");
});

test("the operations document-expiry signal requires the compliance permission", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  for (const url of ["/v1/admin/overview", "/v1/admin/exceptions", "/v1/admin/compliance"]) {
    const res = await app().inject({ method: "GET", url, headers: auth(customerToken) });
    assert.equal(res.statusCode, 403, `${url} must require a platform compliance permission`);
  }
});
