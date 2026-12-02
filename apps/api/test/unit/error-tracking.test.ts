import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createErrorReporter } from "../../src/lib/error-tracking/index.js";

/**
 * Error-tracking sink (§7). The reporter is exercised against a fake `fetch` so
 * the delivery contract — URL, method, HMAC signature, event shape, throttling
 * and failure handling — is proven without a network or a collector.
 */

const IDENTITY = { source: "abuja-machinery-api", appEnv: "staging", version: "0.1.0", commit: "abc123" };

interface Call {
  url: string;
  init: RequestInit;
}

function fakeFetch(calls: Call[], ok = true): typeof fetch {
  return (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return { ok, status: ok ? 202 : 500 } as Response;
  }) as unknown as typeof fetch;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test("a reporter with no URL is disabled and never calls fetch", () => {
  const calls: Call[] = [];
  const reporter = createErrorReporter({ url: "", identity: IDENTITY, fetchImpl: fakeFetch(calls) });
  assert.equal(reporter.enabled, false);
  reporter.report({ code: "INTERNAL", status: 500, message: "boom" });
  assert.equal(calls.length, 0);
});

test("an enabled reporter POSTs a signed, structured event", async () => {
  const calls: Call[] = [];
  const reporter = createErrorReporter({
    url: "https://errors.example/ingest",
    secret: "shhh",
    identity: IDENTITY,
    fetchImpl: fakeFetch(calls),
  });
  assert.equal(reporter.enabled, true);
  reporter.report({
    code: "INTERNAL",
    status: 500,
    message: "boom",
    stack: "Error: boom\n    at x",
    method: "POST",
    route: "/v1/bookings/:id",
    url: "/v1/bookings/abc",
    requestId: "req-1",
    traceId: "a".repeat(32),
    spanId: "b".repeat(16),
    userId: "user-1",
  });
  await settle();

  assert.equal(calls.length, 1);
  const { url, init } = calls[0]!;
  assert.equal(url, "https://errors.example/ingest");
  assert.equal(init.method, "POST");
  const headers = init.headers as Record<string, string>;
  const body = init.body as string;
  assert.equal(headers["x-error-signature"], createHmac("sha256", "shhh").update(body).digest("hex"));

  const event = JSON.parse(body);
  assert.equal(event.source, "abuja-machinery-api");
  assert.equal(event.appEnv, "staging");
  assert.equal(event.version, "0.1.0");
  assert.equal(event.commit, "abc123");
  assert.equal(event.code, "INTERNAL");
  assert.equal(event.status, 500);
  assert.equal(event.message, "boom");
  assert.equal(event.method, "POST");
  assert.equal(event.route, "/v1/bookings/:id");
  assert.equal(event.requestId, "req-1");
  assert.equal(event.traceId, "a".repeat(32));
  assert.equal(event.spanId, "b".repeat(16));
  assert.equal(event.userId, "user-1");
  assert.match(event.eventId, /^[0-9a-f-]{36}$/);
  assert.ok(event.timestamp);
});

test("omitting the secret leaves the delivery unsigned", async () => {
  const calls: Call[] = [];
  const reporter = createErrorReporter({
    url: "https://errors.example/ingest",
    identity: IDENTITY,
    fetchImpl: fakeFetch(calls),
  });
  reporter.report({ code: "INTERNAL", status: 500, message: "boom" });
  await settle();
  const headers = calls[0]!.init.headers as Record<string, string>;
  assert.equal(headers["x-error-signature"], undefined);
});

test("a burst above the per-minute cap is throttled and counted", async () => {
  const calls: Call[] = [];
  let dropped = 0;
  const reporter = createErrorReporter({
    url: "https://errors.example/ingest",
    identity: IDENTITY,
    maxPerMinute: 2,
    fetchImpl: fakeFetch(calls),
    onDrop: () => {
      dropped++;
    },
  });
  for (let i = 0; i < 5; i++) reporter.report({ code: "INTERNAL", status: 500, message: `boom ${i}` });
  await settle();
  assert.equal(calls.length, 2);
  assert.equal(dropped, 3);
});

test("the rolling window frees up after a minute", async () => {
  const calls: Call[] = [];
  let now = 1_000_000;
  const reporter = createErrorReporter({
    url: "https://errors.example/ingest",
    identity: IDENTITY,
    maxPerMinute: 1,
    fetchImpl: fakeFetch(calls),
    now: () => now,
  });
  reporter.report({ code: "INTERNAL", status: 500, message: "a" });
  reporter.report({ code: "INTERNAL", status: 500, message: "b" }); // throttled
  now += 61_000;
  reporter.report({ code: "INTERNAL", status: 500, message: "c" }); // allowed again
  await settle();
  assert.equal(calls.length, 2);
});

test("a failed delivery is surfaced through onError and never throws", async () => {
  let message = "";
  const reporter = createErrorReporter({
    url: "https://errors.example/ingest",
    identity: IDENTITY,
    fetchImpl: (async () => {
      throw new Error("connection refused");
    }) as unknown as typeof fetch,
    onError: (m) => {
      message = m;
    },
  });
  reporter.report({ code: "INTERNAL", status: 500, message: "boom" });
  await settle();
  assert.match(message, /failed to deliver/);
});

test("a non-2xx response is reported as rejected, not delivered", async () => {
  let delivered: boolean | null = null;
  const reporter = createErrorReporter({
    url: "https://errors.example/ingest",
    identity: IDENTITY,
    fetchImpl: fakeFetch([], false),
    onDelivered: (ok) => {
      delivered = ok;
    },
  });
  reporter.report({ code: "INTERNAL", status: 500, message: "boom" });
  await settle();
  assert.equal(delivered, false);
});
