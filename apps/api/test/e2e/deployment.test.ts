import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance } from "fastify";
import { startE2EEnv, type E2EEnv } from "./helpers/e2e-env.js";

/**
 * Deployment-compatibility end-to-end tests (§17 API tests).
 *
 * These exercise the real app via `buildApp()`: the unauthenticated liveness
 * probe, dependency readiness, and CORS behaviour for an allowed vs. an unknown
 * origin. They assert the health surface never leaks secrets or private
 * infrastructure detail, which is what a hosted deploy exposes publicly.
 */

let envObj: E2EEnv | null = null;

before(async () => {
  envObj = await startE2EEnv();
});

after(async () => {
  await envObj?.stop();
});

function app(): FastifyInstance {
  assert.ok(envObj, "e2e environment must be started");
  return envObj.app;
}

test("GET /health is unauthenticated and exposes only safe deployment categories", async () => {
  const res = await app().inject({ method: "GET", url: "/health" });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.equal(body.status, "ok");
  assert.equal(body.deployment.apiVersion, "v1");
  // Worker mode and storage driver are reported as categories, not values.
  assert.ok(["embedded", "external"].includes(body.deployment.workerMode));
  assert.ok(["local", "s3", "synthetic"].includes(body.deployment.storageDriver));
  // No connection strings, keys or secret-looking material.
  assert.doesNotMatch(res.body, /postgresql:\/\//i);
  assert.doesNotMatch(res.body, /(secret|password|access_key|token)/i);
});

test("GET /health/ready reports dependency status without leaking secrets", async () => {
  const res = await app().inject({ method: "GET", url: "/health/ready" });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.equal(body.status, "ready");
  assert.equal(body.components.database.status, "up");
  assert.doesNotMatch(res.body, /postgresql:\/\//i);
});

test("CORS allows the configured web origin and answers a preflight", async () => {
  const preflight = await app().inject({
    method: "OPTIONS",
    url: "/health",
    headers: {
      origin: "http://localhost:3000",
      "access-control-request-method": "GET",
    },
  });
  assert.equal(preflight.headers["access-control-allow-origin"], "http://localhost:3000");

  const simple = await app().inject({
    method: "GET",
    url: "/health",
    headers: { origin: "http://localhost:3000" },
  });
  assert.equal(simple.headers["access-control-allow-origin"], "http://localhost:3000");
  // Credentialed requests are not answered with a wildcard.
  assert.notEqual(simple.headers["access-control-allow-origin"], "*");
});

test("CORS does not echo an unknown origin", async () => {
  const res = await app().inject({
    method: "GET",
    url: "/health",
    headers: { origin: "https://evil.example" },
  });
  assert.equal(res.headers["access-control-allow-origin"], undefined);
});
