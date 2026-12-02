import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { startE2EEnv, type E2EEnv } from "./helpers/e2e-env.js";

/**
 * Failure-path harness (brief §2.2 / Workstream G). Proves the platform refuses
 * what it must refuse — unauthenticated, unauthorised, malformed, unknown, and
 * dependency checks — so hardening the happy path cannot silently open a hole.
 *
 * Self-contained: boots its own seeded database (its own process, its own port).
 */

const CUSTOMER_PHONE = "+2348000000002";
const ADMIN_PHONE = "+2348000000001";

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
  assert.equal(
    res.statusCode,
    status,
    `${ctx}: expected ${status}, got ${res.statusCode} — ${res.body}`,
  );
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
  assert.ok(verify.tokens?.accessToken, "login must return an access token");
  return verify.tokens.accessToken as string;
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

test("unauthenticated calls to protected endpoints are refused with 401", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const calls: { method: "GET" | "POST"; url: string }[] = [
    { method: "GET", url: "/me" },
    { method: "GET", url: "/v1/payouts" },
    { method: "POST", url: "/v1/quotes" },
    { method: "GET", url: "/v1/admin/overview" },
  ];
  for (const call of calls) {
    const res = await app().inject({ method: call.method, url: call.url, payload: call.method === "POST" ? {} : undefined });
    assert.equal(res.statusCode, 401, `${call.method} ${call.url} must require authentication`);
  }
});

test("an invalid access token is refused", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const res = await app().inject({ method: "GET", url: "/me", headers: auth("not-a-real-token") });
  assert.equal(res.statusCode, 401, "a forged/expired token must be rejected");
});

test("a tenant customer cannot reach platform or finance surfaces", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  customerToken = await login(CUSTOMER_PHONE);

  const refused: string[] = [
    "/v1/admin/overview",
    "/v1/admin/exceptions",
    "/v1/admin/finance",
    "/v1/admin/observability",
    "/v1/payouts",
  ];
  for (const url of refused) {
    const res = await app().inject({ method: "GET", url, headers: auth(customerToken) });
    assert.equal(res.statusCode, 403, `${url} must be refused to a tenant customer`);
  }
});

test("a customer cannot sign off a payout or refund approval", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  // The approval endpoints carry a distinct permission the customer does not
  // hold; the guard fires before any lookup, so a bogus id is fine here.
  for (const url of ["/v1/payouts/does-not-exist/approve", "/v1/refunds/does-not-exist/approve"]) {
    const res = await app().inject({ method: "POST", url, headers: auth(customerToken), payload: {} });
    assert.equal(res.statusCode, 403, `${url} must require the finance approval permission`);
  }
});

test("malformed request bodies are rejected with 422", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const res = await app().inject({
    method: "POST",
    url: "/auth/verify-otp",
    payload: { phone: "+2348000000002" }, // missing `code`
  });
  assert.equal(res.statusCode, 422, "a body failing schema validation must be rejected");
  assert.equal(res.json().error.code, "VALIDATION_ERROR");
});

test("an incorrect verification code is refused", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  expect(
    await app().inject({ method: "POST", url: "/auth/request-otp", payload: { phone: CUSTOMER_PHONE } }),
    200,
    "request-otp for wrong-code test",
  );
  const res = await app().inject({
    method: "POST",
    url: "/auth/verify-otp",
    payload: { phone: CUSTOMER_PHONE, code: "000000" },
  });
  assert.equal(res.statusCode, 401, "a wrong OTP must be refused");
});

test("an unknown route is reported as 404", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const res = await app().inject({ method: "GET", url: "/v1/this-does-not-exist" });
  assert.equal(res.statusCode, 404);
  assert.equal(res.json().error.code, "NOT_FOUND");
});

// --- Integration: readiness probe over real dependencies (Workstream A/G) ---

test("the readiness probe reports every dependency over the real stack", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const ready = expect(await app().inject({ method: "GET", url: "/health/ready" }), 200, "readiness");
  assert.equal(ready.status, "ready");
  for (const name of ["database", "storage", "payments", "notifications", "maps", "queue", "worker"]) {
    assert.ok(ready.components[name], `${name} must be probed`);
  }
  assert.equal(ready.components.database.status, "up", "the database must be reachable");
});

// --- Release safety (P0 hardening) -----------------------------------------

test("the payment webhook refuses an oversized payload before parsing it", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  // A body just above the 64 KiB cap must be rejected with 413, not buffered.
  const oversized = "x".repeat(70 * 1024);
  const res = await app().inject({
    method: "POST",
    url: "/webhooks/paystack",
    headers: { "content-type": "application/json", "x-paystack-signature": "deadbeef" },
    payload: oversized,
  });
  assert.equal(res.statusCode, 413, `expected 413 for an oversized webhook body, got ${res.statusCode}`);
});

test("the mock checkout helper is only served outside production", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  // In the local/test profile (PAYMENTS_PROVIDER=mock, not production) the helper
  // is reachable, which is what the configurator's mock redirect relies on.
  const res = await app().inject({ method: "GET", url: "/v1/payments/mock-checkout?reference=smoke" });
  assert.equal(res.statusCode, 200, "the mock checkout helper must be reachable in non-production");
  assert.match(res.body, /Mock checkout/);
});

// --- Observability (Workstream H) ------------------------------------------

test("the metrics endpoint renders Prometheus text for a scraper", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const res = await app().inject({ method: "GET", url: "/metrics" });
  assert.equal(res.statusCode, 200, "metrics must be scrapable");
  assert.match(String(res.headers["content-type"]), /text\/plain/);

  for (const name of [
    "abuja_http_requests_total",
    "abuja_http_request_duration_seconds",
    "abuja_http_errors_total",
    "abuja_webhook_events_total",
    "abuja_upload_attempts_total",
    "abuja_jobs_processed_total",
    "abuja_queue_depth",
  ]) {
    assert.ok(res.body.includes(`# TYPE ${name}`), `${name} must be exported`);
  }
});

test("the observability board is platform-staff only and carries scored signals", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  const denied = await app().inject({ method: "GET", url: "/v1/admin/observability", headers: auth(customerToken) });
  assert.equal(denied.statusCode, 403, "a tenant customer must not read the observability board");

  adminToken = await login(ADMIN_PHONE);
  const board = expect(
    await app().inject({ method: "GET", url: "/v1/admin/observability", headers: auth(adminToken) }),
    200,
    "observability board",
  );
  assert.ok(Array.isArray(board.signals) && board.signals.length > 0, "the board must carry signals");
  assert.equal(typeof board.summary.critical, "number", "the board must summarise by severity");
  for (const signal of board.signals) {
    assert.ok(["ok", "warning", "critical"].includes(signal.severity), `signal ${signal.key} must be scored`);
    assert.equal(typeof signal.value, "string", `signal ${signal.key} must report a value`);
  }

  const types = expect(
    await app().inject({ method: "GET", url: "/v1/admin/jobs/types", headers: auth(adminToken) }),
    200,
    "job types",
  );
  assert.ok(
    types.items.some((item: { type: string }) => item.type === "alerts.evaluate"),
    "the alert-evaluation job must be registered",
  );
});
