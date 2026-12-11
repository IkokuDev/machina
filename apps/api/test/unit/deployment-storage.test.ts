import test from "node:test";
import assert from "node:assert/strict";
import { S3Client } from "@aws-sdk/client-s3";

/**
 * Storage deployment tests (Workstream C / deployment readiness).
 *
 * `src/env.ts` parses `process.env` at import time, so a minimum production-like
 * configuration must be present before the object-store modules (which import
 * `env`) are dynamically imported. AWS SDK calls are mocked — no real bucket is
 * ever contacted.
 */
process.env.DATABASE_URL ??= "postgresql://abuja:abuja@localhost:5433/abuja_mvp?schema=public";
process.env.JWT_SECRET ??= "unit-test-secret-value-0123456789";
process.env.API_PUBLIC_URL ??= "http://localhost:4000";
process.env.OBJECT_STORAGE_DRIVER ??= "s3";
process.env.S3_BUCKET ??= "unit-test-bucket";
process.env.S3_REGION ??= "eu-west-1";
process.env.S3_ACCESS_KEY_ID ??= "unit-key-id";
process.env.S3_SECRET_ACCESS_KEY ??= "unit-secret";
process.env.STORAGE_KEY_PREFIX ??= "production";

const { safeStorageKey, buildStorageKey, newStorageKey } = await import(
  "../../src/lib/objectstore/local.js"
);
const { S3StorageProvider } = await import("../../src/lib/objectstore/s3.js");

/** A fake S3 client that records commands and returns canned responses. */
function fakeClient() {
  const sent: Array<{ name: string; input: Record<string, unknown> }> = [];
  return {
    sent,
    async send(command: unknown) {
      const cmd = command as { constructor: { name: string }; input: Record<string, unknown> };
      sent.push({ name: cmd.constructor.name, input: cmd.input });
      if (cmd.constructor.name === "GetObjectCommand") {
        return { Body: { transformToByteArray: async () => new Uint8Array([1, 2, 3, 4]) } };
      }
      return {};
    },
  };
}

// --- Object-key validation & prefixes --------------------------------------

test("safeStorageKey accepts flat and safe nested object keys", () => {
  assert.equal(safeStorageKey("3f2b-4a.png"), "3f2b-4a.png");
  assert.equal(safeStorageKey("production/document/3f2b-4a.pdf"), "production/document/3f2b-4a.pdf");
});

test("safeStorageKey rejects traversal, absolute and malformed keys", () => {
  for (const bad of [
    "../etc/passwd",
    "production/../secret.png",
    "/etc/passwd",
    "production\\..\\x.png",
    "production//x.png",
    "a/./b.png",
    ".hidden.png",
    "",
    "a".repeat(600),
  ]) {
    assert.throws(() => safeStorageKey(bad), /Invalid storage key/, `expected ${JSON.stringify(bad)} to be rejected`);
  }
});

test("buildStorageKey applies the environment prefix and category segment", () => {
  const key = buildStorageKey("kyc-photo.png", "DOCUMENT");
  assert.match(key, /^production\/document\/[0-9a-f-]+\.png$/);
});

test("newStorageKey stays flat and preserves a safe extension", () => {
  const key = newStorageKey("site.pho.to.png");
  assert.match(key, /^[0-9a-f-]+\.png$/);
});

// --- S3 provider (mocked) ---------------------------------------------------

test("the S3 provider uploads to the configured bucket with server-side encryption", async () => {
  const client = fakeClient();
  const provider = new S3StorageProvider(client as unknown as S3Client);
  await provider.put({
    storageKey: "production/document/x.png",
    data: Buffer.from("hello"),
    contentType: "image/png",
  });
  const [put] = client.sent;
  assert.ok(put, "expected one command to be sent");
  assert.equal(put.name, "PutObjectCommand");
  assert.equal(put.input.Bucket, process.env.S3_BUCKET);
  assert.equal(put.input.Key, "production/document/x.png");
  assert.equal(put.input.ServerSideEncryption, "AES256");
});

test("the S3 provider reads an object back", async () => {
  const client = fakeClient();
  const provider = new S3StorageProvider(client as unknown as S3Client);
  const bytes = await provider.get("production/document/x.png");
  assert.deepEqual([...bytes], [1, 2, 3, 4]);
  const [get] = client.sent;
  assert.ok(get);
  assert.equal(get.name, "GetObjectCommand");
});

test("the S3 provider deletes through an authorised server call only", async () => {
  const client = fakeClient();
  const provider = new S3StorageProvider(client as unknown as S3Client);
  await provider.delete("production/document/x.png");
  const [del] = client.sent;
  assert.ok(del);
  assert.equal(del.name, "DeleteObjectCommand");
  assert.equal(del.input.Key, "production/document/x.png");
});

test("the S3 provider reports readiness without disclosing the bucket name", async () => {
  const ok = fakeClient();
  const healthy = await new S3StorageProvider(ok as unknown as S3Client).check();
  const [head] = ok.sent;
  assert.ok(head);
  assert.equal(head.name, "HeadBucketCommand");
  assert.equal(healthy.ok, true);
  assert.doesNotMatch(healthy.detail, new RegExp(process.env.S3_BUCKET as string));

  const failing = {
    async send() {
      throw Object.assign(new Error("denied"), { name: "AccessDenied" });
    },
  };
  const down = await new S3StorageProvider(failing as unknown as S3Client).check();
  assert.equal(down.ok, false);
});

test("the S3 provider mints short-lived signed URLs with the configured TTL", async () => {
  // Presigning is computed locally from the client config — no network call.
  const provider = new S3StorageProvider(
    new S3Client({
      region: "eu-west-1",
      credentials: { accessKeyId: "unit-key-id", secretAccessKey: "unit-secret" },
    }),
  );
  const url = await provider.signedUrl("production/kyc/subject.png", { ttlSeconds: 120 });
  assert.match(url, /X-Amz-Signature=/);
  assert.match(url, /X-Amz-Expires=120/);
});
