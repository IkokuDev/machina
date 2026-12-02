import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createServer, type Server } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TwilioMessageClient } from "../../src/integrations/notifications/index.js";

/**
 * Provider sandbox suite (brief §3). Every adapter that talks to an external
 * vendor is exercised against a *local* fake that speaks the same HTTP contract
 * as the real provider, so the network paths — success, failure, timeout,
 * outage, malformed replies — are repeatable with no credentials and no
 * internet. `src/env.ts` parses `process.env` at import time, so the minimum
 * configuration must be present before the dynamic imports below.
 */
const uploadsDir = mkdtempSync(join(tmpdir(), "abuja-sandbox-uploads-"));
process.env.DATABASE_URL ??= "postgresql://abuja:abuja@localhost:5433/abuja_mvp?schema=public";
process.env.JWT_SECRET ??= "unit-test-secret-value-0123456789";
process.env.API_PUBLIC_URL ??= "http://localhost:4000";
process.env.OBJECT_STORAGE_DRIVER ??= "local";
process.env.UPLOADS_DIR = uploadsDir;
process.env.MAX_UPLOAD_BYTES = "1024";
process.env.TWILIO_SMS_FROM ??= "+2348000000000";
process.env.TWILIO_WHATSAPP_FROM ??= "whatsapp:+2348000000000";

const { PaystackPaymentProvider } = await import("../../src/integrations/payments/index.js");
const { TwilioNotificationProvider } = await import("../../src/integrations/notifications/index.js");
const { GoogleGeoProvider, MapboxGeoProvider } = await import("../../src/lib/geo/provider.js");
const { persistUpload, readUpload } = await import("../../src/lib/objectstore/index.js");

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M8AAAMBAQDJ/pLvAAAAAElFTkSuQmCC",
  "base64",
);
const EICAR = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";

// --- Fake provider harness -------------------------------------------------

type Handler = (path: string, body: string, res: import("node:http").ServerResponse) => void;

interface FakeServer {
  url: string;
  close: () => Promise<void>;
}

/** Boot a throwaway HTTP server on an ephemeral port that answers like a vendor. */
async function startFakeServer(handler: Handler): Promise<FakeServer> {
  const server: Server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => handler(req.url ?? "/", body, res));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

function json(res: import("node:http").ServerResponse, code: number, payload: unknown): void {
  res.writeHead(code, { "content-type": "application/json" });
  res.end(JSON.stringify(payload));
}

// --- Payments (Paystack) ---------------------------------------------------

test("paystack: initialize returns the provider reference and checkout URL", async () => {
  const srv = await startFakeServer((_path, _body, res) =>
    json(res, 200, {
      status: true,
      message: "Authorization URL created",
      data: { reference: "ref_1", authorization_url: "https://pay.test/x", access_code: "ac_1" },
    }),
  );
  try {
    const provider = new PaystackPaymentProvider("sk_test_x", srv.url);
    const out = await provider.initialize({ email: "a@b.co", amountMinor: 1000, currency: "NGN", reference: "ref_1" });
    assert.equal(out.providerRef, "ref_1");
    assert.equal(out.authorizationUrl, "https://pay.test/x");
    assert.equal(out.accessCode, "ac_1");
  } finally {
    await srv.close();
  }
});

test("paystack: a rejected initialize throws rather than returning a broken checkout", async () => {
  const srv = await startFakeServer((_path, _body, res) => json(res, 200, { status: false, message: "Invalid key" }));
  try {
    const provider = new PaystackPaymentProvider("sk_test_x", srv.url);
    await assert.rejects(
      () => provider.initialize({ email: "a@b.co", amountMinor: 1000, currency: "NGN", reference: "ref_1" }),
      /Paystack initialize failed/,
    );
  } finally {
    await srv.close();
  }
});

test("paystack: verify maps success, failed and pending states", async () => {
  let status = "success";
  const srv = await startFakeServer((_path, _body, res) =>
    json(res, 200, {
      status: true,
      data: { status, amount: 5000, currency: "NGN", reference: "ref_2" },
    }),
  );
  try {
    const provider = new PaystackPaymentProvider("sk_test_x", srv.url);
    assert.equal((await provider.verify("ref_2")).status, "success");
    assert.equal((await provider.verify("ref_2")).amountMinor, 5000);
    status = "failed";
    assert.equal((await provider.verify("ref_2")).status, "failed");
    status = "abandoned";
    assert.equal((await provider.verify("ref_2")).status, "pending");
  } finally {
    await srv.close();
  }
});

test("paystack: refund reports success with a provider reference and failure on rejection", async () => {
  const okSrv = await startFakeServer((_path, _body, res) => json(res, 200, { status: true, data: { id: 42 } }));
  const badSrv = await startFakeServer((_path, _body, res) =>
    json(res, 400, { status: false, message: "Transaction not found" }),
  );
  try {
    const ok = new PaystackPaymentProvider("sk_test_x", okSrv.url);
    assert.deepEqual(await ok.refund({ reference: "ref_3", amountMinor: 100 }), {
      status: "success",
      providerRef: "42",
    });
    const bad = new PaystackPaymentProvider("sk_test_x", badSrv.url);
    const failed = await bad.refund({ reference: "ref_3", amountMinor: 100 });
    assert.equal(failed.status, "failed");
    assert.match(failed.error ?? "", /Transaction not found/);
  } finally {
    await okSrv.close();
    await badSrv.close();
  }
});

test("paystack: a hanging provider fails on the request timeout instead of blocking", async () => {
  // Never responds; the short timeout must abort the call.
  const srv = await startFakeServer(() => undefined);
  try {
    const provider = new PaystackPaymentProvider("sk_test_x", srv.url, 100);
    await assert.rejects(
      () => provider.initialize({ email: "a@b.co", amountMinor: 1000, currency: "NGN", reference: "ref_4" }),
    );
  } finally {
    await srv.close();
  }
});

test("paystack: an unreachable provider (outage) surfaces as a failure", async () => {
  // Bind then immediately release a port so nothing is listening.
  const srv = await startFakeServer((_path, _body, res) => json(res, 200, {}));
  const url = srv.url;
  await srv.close();
  const provider = new PaystackPaymentProvider("sk_test_x", url, 500);
  await assert.rejects(
    () => provider.initialize({ email: "a@b.co", amountMinor: 1000, currency: "NGN", reference: "ref_5" }),
  );
});

test("paystack: webhook signatures are accepted only when the HMAC matches the raw body", () => {
  const provider = new PaystackPaymentProvider("sk_live_secret", "http://unused");
  const body = JSON.stringify({ event: "charge.success", data: { reference: "ref_6", amount: 5000 } });
  const good = createHmac("sha512", "sk_live_secret").update(body).digest("hex");
  assert.equal(provider.verifyWebhookSignature(body, good), true, "a correctly-signed body is accepted");
  assert.equal(provider.verifyWebhookSignature(body, undefined), false, "a missing signature is refused");
  assert.equal(provider.verifyWebhookSignature(body, `${good}00`), false, "a tampered signature is refused");
  assert.equal(
    provider.verifyWebhookSignature(body.replace("5000", "1"), good),
    false,
    "a replayed signature over a changed body is refused",
  );
});

// --- Notifications (Twilio) ------------------------------------------------

function fakeTwilioClient(impl: TwilioMessageClient["messages"]["create"]): TwilioMessageClient {
  return { messages: { create: impl } };
}

test("twilio: a successful send returns the provider message id", async () => {
  let capturedTo = "";
  const provider = new TwilioNotificationProvider(
    "AC_test",
    "token",
    fakeTwilioClient(async (input) => {
      capturedTo = input.to;
      return { sid: "SM123" };
    }),
  );
  const result = await provider.send({ channel: "SMS", to: "+2348012345678", body: "Booking confirmed" });
  assert.deepEqual(result, { status: "SENT", providerRef: "SM123" });
  assert.equal(capturedTo, "+2348012345678");
});

test("twilio: WhatsApp sends are normalised to the whatsapp: channel", async () => {
  let capturedTo = "";
  let capturedFrom = "";
  const provider = new TwilioNotificationProvider(
    "AC_test",
    "token",
    fakeTwilioClient(async (input) => {
      capturedTo = input.to;
      capturedFrom = input.from;
      return { sid: "SM_wa" };
    }),
  );
  await provider.send({ channel: "WHATSAPP", to: "+2348012345678", body: "hi" });
  assert.equal(capturedTo, "whatsapp:+2348012345678");
  assert.equal(capturedFrom, "whatsapp:+2348000000000");
});

test("twilio: a provider error is reported, never thrown into the caller", async () => {
  const provider = new TwilioNotificationProvider(
    "AC_test",
    "token",
    fakeTwilioClient(async () => {
      throw new Error("Twilio rate limit exceeded");
    }),
  );
  const result = await provider.send({ channel: "SMS", to: "+2348012345678", body: "x" });
  assert.equal(result.status, "FAILED");
  assert.match(result.error ?? "", /rate limit exceeded/);
});

// --- Maps (Google / Mapbox) ------------------------------------------------

test("google: geocoding resolves coordinates and attributes the provider", async () => {
  const srv = await startFakeServer((path, _body, res) => {
    assert.match(path, /\/maps\/api\/geocode\/json/);
    json(res, 200, {
      results: [{ formatted_address: "Idu Industrial District, Abuja", geometry: { location: { lat: 9.05, lng: 7.35 } } }],
    });
  });
  try {
    const provider = new GoogleGeoProvider("key", 1.3, srv.url);
    const place = await provider.geocode("Idu, Abuja");
    assert.ok(place);
    assert.equal(place?.latitude, 9.05);
    assert.equal(place?.provider, "google");
  } finally {
    await srv.close();
  }
});

test("google: a non-200 geocode response degrades to null (manual override expected)", async () => {
  const srv = await startFakeServer((_path, _body, res) => json(res, 500, {}));
  try {
    const provider = new GoogleGeoProvider("key", 1.3, srv.url);
    assert.equal(await provider.geocode("nowhere"), null);
  } finally {
    await srv.close();
  }
});

test("google: routing returns the provider distance on success and a haversine estimate on failure", async () => {
  const okSrv = await startFakeServer((_path, _body, res) =>
    json(res, 200, { rows: [{ elements: [{ distance: { value: 12345 }, duration: { value: 1200 } }] }] }),
  );
  const badSrv = await startFakeServer((_path, _body, res) => json(res, 502, {}));
  try {
    const from = { latitude: 9.05, longitude: 7.35 };
    const to = { latitude: 9.1, longitude: 7.4 };
    const ok = new GoogleGeoProvider("key", 1.3, okSrv.url);
    const routed = await ok.route(from, to);
    assert.equal(routed.source, "provider");
    assert.equal(routed.distanceKm, 12.35);
    assert.equal(routed.durationMinutes, 20);

    const bad = new GoogleGeoProvider("key", 1.3, badSrv.url);
    const fallback = await bad.route(from, to);
    assert.equal(fallback.source, "haversine");
    assert.ok(fallback.distanceKm > 0);
  } finally {
    await okSrv.close();
    await badSrv.close();
  }
});

test("mapbox: geocoding and routing parse the v5 payloads", async () => {
  const srv = await startFakeServer((path, _body, res) => {
    if (path.includes("/geocoding/v5/")) {
      json(res, 200, { features: [{ place_name: "Lugbe, Abuja", center: [7.32, 9.02] }] });
      return;
    }
    json(res, 200, { routes: [{ distance: 5000, duration: 600 }] });
  });
  try {
    const provider = new MapboxGeoProvider("token", 1.3, srv.url);
    const place = await provider.geocode("Lugbe");
    assert.equal(place?.latitude, 9.02);
    assert.equal(place?.longitude, 7.32);
    assert.equal(place?.provider, "mapbox");

    const routed = await provider.route({ latitude: 9.02, longitude: 7.32 }, { latitude: 9.05, longitude: 7.4 });
    assert.equal(routed.source, "provider");
    assert.equal(routed.distanceKm, 5);
    assert.equal(routed.durationMinutes, 10);
  } finally {
    await srv.close();
  }
});

// --- Object storage (facade over the local driver) -------------------------

test("storage: a private upload round-trips and infected or oversize files are refused", async () => {
  const stored = await persistUpload({
    fileName: "site.png",
    declaredMime: "image/png",
    kind: "PHOTO",
    dataBase64: PNG.toString("base64"),
  });
  assert.equal(stored.provider, "local");
  assert.equal(stored.scanStatus, "CLEAN");
  assert.ok(stored.checksum.length === 64);

  const bytes = await readUpload(stored.storageKey, "local");
  assert.equal(bytes.length, PNG.length);

  await assert.rejects(readUpload("does-not-exist.png", "local"), /not found|ENOENT/i);

  await assert.rejects(
    () =>
      persistUpload({
        fileName: "malware.pdf",
        declaredMime: "application/pdf",
        kind: "DOCUMENT",
        dataBase64: Buffer.from(EICAR, "latin1").toString("base64"),
      }),
    /malware scanner/i,
  );

  await assert.rejects(
    () =>
      persistUpload({
        fileName: "big.png",
        declaredMime: "image/png",
        kind: "PHOTO",
        dataBase64: Buffer.concat([PNG, Buffer.alloc(2048)]).toString("base64"),
      }),
    /exceeds/i,
  );
});

test.after(() => {
  rmSync(uploadsDir, { recursive: true, force: true });
});
