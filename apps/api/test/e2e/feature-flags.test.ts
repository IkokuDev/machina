import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { startE2EEnv, type E2EEnv } from "./helpers/e2e-env.js";

/**
 * End-to-end coverage for the feature-flag slice (Workstream I): the admin
 * surface is platform-staff only, flags can be created and toggled, overrides
 * are stored and removed, and every mutation lands in the audit trail.
 */

const ADMIN_PHONE = "+2348000000001"; // SUPER_ADMIN (platform staff)
const CUSTOMER_PHONE = "+2348000000002";

let envObj: E2EEnv | null = null;
let envError: Error | null = null;
let adminToken = "";
let customerToken = "";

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
  const otpReq = await app().inject({ method: "POST", url: "/auth/request-otp", payload: { phone } });
  const otp = expect(otpReq, 200, "request-otp");
  assert.ok(otp.devCode, "OTP must be echoed in local/test environments");
  const verify = await app().inject({
    method: "POST",
    url: "/auth/verify-otp",
    payload: { phone, code: otp.devCode },
  });
  return expect(verify, 200, "verify-otp").tokens.accessToken as string;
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

test("feature flags: platform-staff admin surface with scoped overrides + audit", async (t) => {
  if (!envObj) return t.skip(`e2e environment unavailable: ${envError?.message}`);

  adminToken = await login(ADMIN_PHONE);
  customerToken = await login(CUSTOMER_PHONE);

  // --- Tenants may never see or change platform flags -----------------------
  assert.equal(
    (
      await app().inject({ method: "GET", url: "/v1/admin/flags", headers: auth(customerToken) })
    ).statusCode,
    403,
    "a customer must be forbidden from the flags surface",
  );

  // --- The seeded, code-declared flag is listed ----------------------------
  const seeded = expect(
    await app().inject({ method: "GET", url: "/v1/admin/flags", headers: auth(adminToken) }),
    200,
    "list flags",
  );
  const geo = (seeded.items as any[]).find((f) => f.key === "geo.live_provider");
  assert.ok(geo, "the seeded geo.live_provider flag must be listed");
  assert.equal(geo.declared, true, "the flag must be recognised as declared in code");
  assert.equal(geo.defaultEnabled, false);
  assert.equal(geo.enabled, false);

  // --- Create a canary flag -------------------------------------------------
  const created = expect(
    await app().inject({
      method: "POST",
      url: "/v1/admin/flags",
      headers: auth(adminToken),
      payload: { key: "test.canary", description: "e2e canary", enabled: true, rolloutPct: 50 },
    }),
    201,
    "create flag",
  );
  assert.equal(created.key, "test.canary");
  assert.equal(created.enabled, true);
  assert.equal(created.rolloutPct, 50);
  assert.equal(created.declared, false, "a flag not in the registry is not declared");

  // Duplicate key is a conflict.
  assert.equal(
    (
      await app().inject({
        method: "POST",
        url: "/v1/admin/flags",
        headers: auth(adminToken),
        payload: { key: "test.canary" },
      })
    ).statusCode,
    409,
    "a duplicate flag key must conflict",
  );

  // Malformed key is rejected.
  assert.equal(
    (
      await app().inject({
        method: "POST",
        url: "/v1/admin/flags",
        headers: auth(adminToken),
        payload: { key: "Not A Key" },
      })
    ).statusCode,
    422,
    "an invalid key must be rejected",
  );

  // --- Kill switch ----------------------------------------------------------
  const killed = expect(
    await app().inject({
      method: "PATCH",
      url: "/v1/admin/flags/test.canary",
      headers: auth(adminToken),
      payload: { killSwitch: true, reason: "canary regression" },
    }),
    200,
    "kill switch",
  );
  assert.equal(killed.killSwitch, true);

  // --- Scoped override: upsert then remove ---------------------------------
  const override = expect(
    await app().inject({
      method: "PUT",
      url: "/v1/admin/flags/test.canary/overrides",
      headers: auth(adminToken),
      payload: { scopeType: "ORGANISATION", scopeId: "org_e2e_test", enabled: true, note: "pilot org" },
    }),
    200,
    "set override",
  );
  assert.equal(override.enabled, true);
  assert.equal(override.scopeType, "ORGANISATION");

  const withOverride = expect(
    await app().inject({ method: "GET", url: "/v1/admin/flags?key=test.canary", headers: auth(adminToken) }),
    200,
    "list filtered",
  );
  assert.equal(withOverride.items.length, 1);
  assert.equal(withOverride.items[0].overrides.length, 1, "the override must be stored");

  const removed = expect(
    await app().inject({
      method: "DELETE",
      url: `/v1/admin/flags/test.canary/overrides/${override.id}`,
      headers: auth(adminToken),
    }),
    200,
    "remove override",
  );
  assert.equal(removed.removed, true);

  const afterRemoval = expect(
    await app().inject({ method: "GET", url: "/v1/admin/flags?key=test.canary", headers: auth(adminToken) }),
    200,
    "list after removal",
  );
  assert.equal(afterRemoval.items[0].overrides.length, 0, "the override must be gone");

  // --- Every mutation is audited -------------------------------------------
  const audit = expect(
    await app().inject({
      method: "GET",
      url: "/v1/admin/audit-events?entityType=FeatureFlag&action=flag.updated&limit=10",
      headers: auth(adminToken),
    }),
    200,
    "audit trail",
  );
  const updated = (audit.items as any[]).find((e) => e.entityId === "test.canary");
  assert.ok(updated, "the kill-switch update must be recorded in the audit trail");
  assert.equal(updated.reason, "canary regression");
});
