import test from "node:test";
import assert from "node:assert/strict";

/**
 * Storage helper unit tests (Workstream C). `src/env.ts` parses `process.env`
 * at import time, so the minimum configuration must be present before the
 * object-store modules (which import `env`) are dynamically imported.
 */
process.env.DATABASE_URL ??= "postgresql://abuja:abuja@localhost:5433/abuja_mvp?schema=public";
process.env.JWT_SECRET ??= "unit-test-secret-value-0123456789";
process.env.API_PUBLIC_URL ??= "http://localhost:4000";
process.env.OBJECT_STORAGE_DRIVER ??= "local";
process.env.STORAGE_SCANNER ??= "signature";

const { sniffMime, validateUpload } = await import("../../src/lib/objectstore/validate.js");
const { localSignedUrl, verifyLocalToken } = await import("../../src/lib/objectstore/local.js");
const { getScanner } = await import("../../src/lib/objectstore/scan.js");

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M8AAAMBAQDJ/pLvAAAAAElFTkSuQmCC",
  "base64",
);
const EICAR = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";

test("sniffMime recognises common media from their leading bytes", () => {
  assert.equal(sniffMime(PNG), "image/png");
  assert.equal(sniffMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), "image/jpeg");
  assert.equal(sniffMime(Buffer.from("%PDF-1.4", "latin1")), "application/pdf");
  assert.equal(sniffMime(Buffer.from("not a known type")), null);
});

test("validateUpload accepts a real image whose type matches its bytes", () => {
  const result = validateUpload({
    fileName: "site.png",
    declaredMime: "image/png",
    kind: "PHOTO",
    dataBase64: PNG.toString("base64"),
  });
  assert.equal(result.mimeType, "image/png");
  assert.equal(result.sniffedMime, "image/png");
});

test("validateUpload rejects unsupported, mis-kind and mis-declared uploads", () => {
  assert.throws(
    () => validateUpload({ fileName: "a.exe", declaredMime: "application/x-msdownload", kind: "DOCUMENT", dataBase64: PNG.toString("base64") }),
    /Unsupported file type/,
  );
  assert.throws(
    () => validateUpload({ fileName: "a.pdf", declaredMime: "application/pdf", kind: "PHOTO", dataBase64: PNG.toString("base64") }),
    /cannot have type/,
  );
  assert.throws(
    () => validateUpload({ fileName: "a.png", declaredMime: "image/png", kind: "PHOTO", dataBase64: Buffer.from([0xff, 0xd8, 0xff, 0xe0]).toString("base64") }),
    /does not match the declared type/,
  );
});

test("a local signed URL round-trips and is bound to its key, content type and expiry", () => {
  const url = new URL(localSignedUrl("abc.png", { contentType: "image/png", ttlSeconds: 300 }));
  const exp = Number(url.searchParams.get("exp"));
  const sig = url.searchParams.get("sig") ?? "";
  assert.ok(verifyLocalToken("abc.png", exp, sig, "image/png"), "the minted token must verify");
  assert.equal(verifyLocalToken("other.png", exp, sig, "image/png"), false, "a different key must fail");
  assert.equal(verifyLocalToken("abc.png", exp, sig, "text/html"), false, "a different content type must fail");
  assert.equal(verifyLocalToken("abc.png", exp, sig + "00", "image/png"), false, "a tampered signature must fail");
});

test("an expired signed URL is refused", () => {
  const url = new URL(localSignedUrl("abc.png", { ttlSeconds: -1 }));
  const exp = Number(url.searchParams.get("exp"));
  const sig = url.searchParams.get("sig") ?? "";
  assert.equal(verifyLocalToken("abc.png", exp, sig), false);
});

test("the signature scanner flags the EICAR test string and passes clean media", async () => {
  const scanner = getScanner();
  assert.equal((await scanner.scan(Buffer.from(EICAR, "latin1"), { fileName: "x.pdf", mimeType: "application/pdf" })).status, "INFECTED");
  assert.equal((await scanner.scan(PNG, { fileName: "x.png", mimeType: "image/png" })).status, "CLEAN");
});
