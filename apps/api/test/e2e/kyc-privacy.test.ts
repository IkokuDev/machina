import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { startE2EEnv, type E2EEnv } from "./helpers/e2e-env.js";

/**
 * KYC & compliance-document privacy regression suite (pilot packaging, Part 2 §4).
 *
 * Proves the negative cases the brief calls out, using only synthetic documents:
 *  - a customer cannot read a supplier/operator KYC document (authenticated or not);
 *  - one operator cannot read another operator's document, profile or credentials;
 *  - one technician cannot read another technician's profile or credentials;
 *  - one supplier cannot read, mutate, remove or submit another supplier's documents;
 *  - an unauthenticated request using an *expired* signed URL is refused.
 *
 * Every asset here is a real private-storage upload (DOCUMENT kind), served only
 * through the server-side permission check and the expiring signed-URL path.
 * Self-contained: boots its own seeded database on its own port.
 */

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

// Distinct, obviously-non-seed numbers so every run registers fresh accounts.
let seq = 0;
function freshPhone(): string {
  seq += 1;
  return `+23493${String(Date.now()).slice(-6)}${String(seq).padStart(2, "0")}`;
}

// The OTP endpoints are rate-limited per IP; present a distinct client each time.
let ipSeq = 0;
function clientIp(): string {
  ipSeq += 1;
  return `10.88.${Math.floor(ipSeq / 250)}.${ipSeq % 250}`;
}

type Intent = "CUSTOMER" | "SUPPLIER" | "OPERATOR" | "PDI_TECHNICIAN";

/** Register a brand-new account of the given intent and return its access token. */
async function signup(intent: Intent, fullName: string): Promise<string> {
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
      payload: { phone, code: otp.devCode, fullName, intent },
      remoteAddress: clientIp(),
    }),
    200,
    "verify-otp",
  );
  assert.ok(res.tokens?.accessToken, "sign-up must return an access token");
  return res.tokens.accessToken as string;
}

// A minimal, valid PDF (real signature) used as a synthetic KYC document.
const PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n", "latin1").toString("base64");

/** Upload a synthetic KYC document and return its asset id. */
async function uploadDocument(token: string): Promise<string> {
  const asset = expect(
    await app().inject({
      method: "POST",
      url: "/v1/assets",
      headers: auth(token),
      payload: { kind: "DOCUMENT", fileName: "kyc.pdf", mimeType: "application/pdf", dataBase64: PDF },
    }),
    201,
    "document upload",
  );
  return asset.id as string;
}

before(async () => {
  try {
    envObj = await startE2EEnv();
  } catch (err) {
    envError = err as Error;
  }
});

after(async () => {
  await envObj?.stop();
});

test("a customer cannot read a supplier/operator KYC document", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const ownerToken = await signup("OPERATOR", "Owner One");
  const assetId = await uploadDocument(ownerToken);
  const customerToken = await signup("CUSTOMER", "Curious Customer");

  // A signed-in customer is refused the bytes and the signed URL.
  const content = await app().inject({ method: "GET", url: `/v1/assets/${assetId}/content`, headers: auth(customerToken) });
  assert.equal(content.statusCode, 403, `a customer must not read another user's KYC document — ${content.body}`);

  const url = await app().inject({ method: "GET", url: `/v1/assets/${assetId}/url`, headers: auth(customerToken) });
  assert.equal(url.statusCode, 403, "a customer must not mint a signed URL for another user's KYC document");

  // An anonymous caller is refused too (401 — no identity to authorise).
  const anon = await app().inject({ method: "GET", url: `/v1/assets/${assetId}/content` });
  assert.equal(anon.statusCode, 401, "an anonymous read of a private document must be refused");

  // The uploader can still read their own document.
  const owner = await app().inject({ method: "GET", url: `/v1/assets/${assetId}/content`, headers: auth(ownerToken) });
  assert.equal(owner.statusCode, 200, "the uploader must retain access to their own document");
});

test("one operator cannot read another operator's document, profile or credentials", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const aToken = await signup("OPERATOR", "Operator A");
  const bToken = await signup("OPERATOR", "Operator B");

  const operatorA = expect(
    await app().inject({
      method: "POST",
      url: "/v1/onboarding/operators",
      headers: auth(aToken),
      payload: { fullName: "Operator A", dailyRateMinor: "10000000", classCodes: ["20T"], serviceAreaCodes: ["CENTRAL"] },
    }),
    201,
    "create operator A",
  );
  const assetA = await uploadDocument(aToken);
  expect(
    await app().inject({
      method: "POST",
      url: `/v1/onboarding/operators/${operatorA.id}/credentials`,
      headers: auth(aToken),
      payload: { credentialType: "GOVERNMENT_ID", number: "ID-A", assetId: assetA },
    }),
    201,
    "operator A credential",
  );

  // B cannot read A's document bytes.
  const content = await app().inject({ method: "GET", url: `/v1/assets/${assetA}/content`, headers: auth(bToken) });
  assert.equal(content.statusCode, 403, "operator B must not read operator A's credential document");

  // B cannot edit A's profile.
  const patch = await app().inject({
    method: "PATCH",
    url: `/v1/onboarding/operators/${operatorA.id}`,
    headers: auth(bToken),
    payload: { fullName: "Hijacked" },
  });
  assert.equal(patch.statusCode, 403, "operator B must not edit operator A's profile");

  // B cannot add a credential to A's profile.
  const credential = await app().inject({
    method: "POST",
    url: `/v1/onboarding/operators/${operatorA.id}/credentials`,
    headers: auth(bToken),
    payload: { credentialType: "GOVERNMENT_ID" },
  });
  assert.equal(credential.statusCode, 403, "operator B must not add credentials to operator A's profile");

  // B cannot submit A's profile for review.
  const submit = await app().inject({ method: "POST", url: `/v1/onboarding/operators/${operatorA.id}/submit`, headers: auth(bToken) });
  assert.equal(submit.statusCode, 403, "operator B must not submit operator A's profile");

  // B's own overview never contains A's profile.
  const mine = expect(await app().inject({ method: "GET", url: "/v1/onboarding/me", headers: auth(bToken) }), 200, "operator B overview");
  assert.ok(
    !(mine.operators as { id: string }[]).some((o) => o.id === operatorA.id),
    "operator B's overview must not contain operator A's profile",
  );
});

test("one technician cannot read another technician's profile or credentials", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const t1Token = await signup("PDI_TECHNICIAN", "Tech One");
  const t2Token = await signup("PDI_TECHNICIAN", "Tech Two");

  const tech1 = expect(
    await app().inject({
      method: "POST",
      url: "/v1/onboarding/technicians",
      headers: auth(t1Token),
      payload: { fullName: "Tech One", serviceAreaCodes: ["CENTRAL"] },
    }),
    201,
    "create technician 1",
  );
  expect(
    await app().inject({
      method: "POST",
      url: `/v1/onboarding/technicians/${tech1.id}/credentials`,
      headers: auth(t1Token),
      payload: { credentialType: "TECHNICIAN_CERTIFICATION", number: "TC-1" },
    }),
    201,
    "technician 1 credential",
  );

  const patch = await app().inject({
    method: "PATCH",
    url: `/v1/onboarding/technicians/${tech1.id}`,
    headers: auth(t2Token),
    payload: { fullName: "Hijacked" },
  });
  assert.equal(patch.statusCode, 403, "technician 2 must not edit technician 1's profile");

  const credential = await app().inject({
    method: "POST",
    url: `/v1/onboarding/technicians/${tech1.id}/credentials`,
    headers: auth(t2Token),
    payload: { credentialType: "TECHNICIAN_CERTIFICATION" },
  });
  assert.equal(credential.statusCode, 403, "technician 2 must not add credentials to technician 1's profile");

  const mine = expect(await app().inject({ method: "GET", url: "/v1/onboarding/me", headers: auth(t2Token) }), 200, "technician 2 overview");
  assert.ok(
    !(mine.technicians as { id: string }[]).some((x) => x.id === tech1.id),
    "technician 2's overview must not contain technician 1's profile",
  );
});

test("one supplier cannot read, mutate, remove or submit another supplier's documents", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const xToken = await signup("SUPPLIER", "Supplier X");
  const yToken = await signup("SUPPLIER", "Supplier Y");

  const supplierX = expect(
    await app().inject({
      method: "POST",
      url: "/v1/onboarding/supplier",
      headers: auth(xToken),
      payload: { displayName: "Supplier X Ltd", type: "MACHINE_OWNER" },
    }),
    201,
    "create supplier X",
  );

  const docX = expect(
    await app().inject({
      method: "POST",
      url: `/v1/onboarding/suppliers/${supplierX.id}/documents`,
      headers: auth(xToken),
      payload: { docCode: "CAC_CERTIFICATE", number: "RC-123" },
    }),
    201,
    "supplier X document",
  );

  // Y cannot attach a document to X's supplier profile.
  const add = await app().inject({
    method: "POST",
    url: `/v1/onboarding/suppliers/${supplierX.id}/documents`,
    headers: auth(yToken),
    payload: { docCode: "TIN", number: "TIN-9" },
  });
  assert.equal(add.statusCode, 403, "supplier Y must not add documents to supplier X");

  // Y cannot remove X's document.
  const remove = await app().inject({
    method: "DELETE",
    url: `/v1/onboarding/suppliers/${supplierX.id}/documents/${docX.id}`,
    headers: auth(yToken),
  });
  assert.equal(remove.statusCode, 403, "supplier Y must not remove supplier X's document");

  // Y cannot submit X for verification.
  const submit = await app().inject({ method: "POST", url: `/v1/onboarding/suppliers/${supplierX.id}/submit`, headers: auth(yToken) });
  assert.equal(submit.statusCode, 403, "supplier Y must not submit supplier X for review");

  // X's document still exists (Y's attempts changed nothing).
  const stillThere = await app().prisma.complianceDocument.findUnique({ where: { id: docX.id } });
  assert.ok(stillThere, "supplier X's document must still exist after supplier Y's attempts");

  // Y's overview never contains X's supplier profile.
  const mine = expect(await app().inject({ method: "GET", url: "/v1/onboarding/me", headers: auth(yToken) }), 200, "supplier Y overview");
  assert.ok(
    !(mine.suppliers as { id: string }[]).some((s) => s.id === supplierX.id),
    "supplier Y's overview must not contain supplier X's profile",
  );
});

test("an unauthenticated request using an expired signed URL is refused", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const token = await signup("OPERATOR", "URL Owner");
  const assetId = await uploadDocument(token);

  // A freshly minted signed URL works without a session (the token is the authorisation).
  const signed = expect(
    await app().inject({ method: "GET", url: `/v1/assets/${assetId}/url`, headers: auth(token) }),
    200,
    "mint signed url",
  );
  const live = new URL(signed.url as string);
  const liveRes = await app().inject({ method: "GET", url: `${live.pathname}${live.search}` });
  assert.equal(liveRes.statusCode, 200, "a fresh signed URL must work without a session");

  // An already-expired token (same signer) must be refused.
  const { localSignedUrl } = await import("../../src/lib/objectstore/local.js");
  const expired = new URL(localSignedUrl("synthetic-kyc.pdf", { ttlSeconds: -10, contentType: "application/pdf" }));
  const expiredRes = await app().inject({ method: "GET", url: `${expired.pathname}${expired.search}` });
  assert.equal(expiredRes.statusCode, 403, "an unauthenticated request using an expired signed URL must be refused");
});
