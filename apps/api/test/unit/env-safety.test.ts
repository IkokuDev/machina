import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

/**
 * Production-safety guard tests (§2). They boot the real `env.ts` in a child
 * process with a controlled environment — exactly what the server does at
 * startup — and assert that the process refuses to run when the pilot profile is
 * configured with a local-only / mock-only / development-only setting, a
 * placeholder secret, or a missing live-provider credential.
 *
 * This is the automated proof behind the checklist item "mock payment, console
 * notifications, local object storage, dev OTP echo, insecure URLs and localhost
 * CORS cannot run in the live pilot environment".
 */

const here = dirname(fileURLToPath(import.meta.url));
const apiRoot = resolve(here, "..", "..");

/** A fully-safe production profile: every field a live pilot needs, nothing local. */
const SAFE_PROD: Record<string, string> = {
  NODE_ENV: "production",
  APP_ENV: "production",
  SERVICE_NAME: "abuja-machinery-api",
  JWT_SECRET: "b7f1c0d2e3a4958670f1e2d3c4b5a69788796a5b4c3d2e1f00112233445566aa",
  OTP_DEV_ECHO: "false",
  CORS_ORIGINS: "https://app.abuja.example",
  API_PUBLIC_URL: "https://api.abuja.example",
  WEB_PUBLIC_URL: "https://app.abuja.example",
  DATABASE_URL: "postgresql://abuja:pw@db.internal:5432/abuja?schema=public",
  PAYMENTS_PROVIDER: "paystack",
  PAYSTACK_SECRET_KEY: "sk_live_placeholder_for_test",
  NOTIFICATIONS_PROVIDER: "twilio",
  TWILIO_ACCOUNT_SID: "ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
  TWILIO_AUTH_TOKEN: "twilio-token",
  OBJECT_STORAGE_DRIVER: "s3",
  S3_BUCKET: "abuja-pilot",
  S3_ACCESS_KEY_ID: "key-id",
  S3_SECRET_ACCESS_KEY: "secret",
  GEO_PROVIDER: "google",
  GOOGLE_MAPS_API_KEY: "google-key",
  TRUST_PROXY: "10.0.0.0/8",
  METRICS_TOKEN: "scrape-token",
  SMS_WEBHOOK_SECRET: "sms-secret",
  ERROR_TRACKING_WEBHOOK_URL: "https://errors.abuja.example/ingest",
  ERROR_TRACKING_SECRET: "error-report-secret",
};

interface BootResult {
  code: number | null;
  stderr: string;
  stdout: string;
}

/** Boot `src/env.ts` with SAFE_PROD plus the given overrides (`undefined` deletes a key). */
function boot(overrides: Record<string, string | undefined>): BootResult {
  const env: Record<string, string> = {
    PATH: process.env.PATH ?? "",
    HOME: process.env.HOME ?? "",
    ...SAFE_PROD,
  };
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) delete env[key];
    else env[key] = value;
  }
  const res = spawnSync(process.execPath, ["--import", "tsx", "src/env.ts"], {
    cwd: apiRoot,
    env,
    encoding: "utf8",
  });
  return { code: res.status, stderr: res.stderr ?? "", stdout: res.stdout ?? "" };
}

/** Assert the process refused to start, naming the expected reason. */
function assertRefused(result: BootResult, reason: string) {
  assert.equal(result.code, 1, `expected exit 1, got ${result.code}\n${result.stderr}`);
  assert.match(result.stderr, /refused to start/i);
  assert.ok(
    result.stderr.includes(reason),
    `expected the refusal to name "${reason}"\n${result.stderr}`,
  );
}

test("a fully-safe production profile boots cleanly (exit 0)", () => {
  const result = boot({});
  assert.equal(result.code, 0, `expected exit 0, got ${result.code}\n${result.stderr}`);
  assert.doesNotMatch(result.stderr, /refused to start/i);
});

test("mock checkout is refused in production", () => {
  assertRefused(boot({ PAYMENTS_PROVIDER: "mock" }), "PAYMENTS_PROVIDER must not be 'mock' in production");
});

test("the console notification driver is refused in production", () => {
  assertRefused(
    boot({ NOTIFICATIONS_PROVIDER: "console" }),
    "NOTIFICATIONS_PROVIDER must not be 'console' in production",
  );
});

test("local object storage is refused in production", () => {
  assertRefused(
    boot({ OBJECT_STORAGE_DRIVER: "local" }),
    "OBJECT_STORAGE_DRIVER must not be 'local' in production",
  );
});

test("development OTP echo is refused in production", () => {
  assertRefused(boot({ OTP_DEV_ECHO: "true" }), "OTP_DEV_ECHO must be false in production");
});

test("a placeholder JWT secret is refused in production", () => {
  assertRefused(
    boot({ JWT_SECRET: "change-me-in-every-environment-please-use-a-long-random-value" }),
    "JWT_SECRET is still the placeholder value",
  );
});

test("localhost CORS is refused in production", () => {
  assertRefused(boot({ CORS_ORIGINS: "http://localhost:3000" }), "CORS_ORIGINS must not contain localhost");
});

test("a non-HTTPS public URL is refused in production", () => {
  assertRefused(boot({ API_PUBLIC_URL: "http://api.abuja.example" }), "API_PUBLIC_URL must use https in production");
});

test("a missing live-payment credential is refused when deployed", () => {
  assertRefused(
    boot({ PAYMENTS_PROVIDER: "paystack", PAYSTACK_SECRET_KEY: undefined }),
    "PAYSTACK_SECRET_KEY is required when PAYMENTS_PROVIDER=paystack",
  );
});

test("a missing Twilio credential is refused when deployed", () => {
  assertRefused(
    boot({ NOTIFICATIONS_PROVIDER: "twilio", TWILIO_AUTH_TOKEN: undefined }),
    "Twilio credentials are required when NOTIFICATIONS_PROVIDER=twilio",
  );
});

test("a missing maps credential for the selected provider is refused when deployed", () => {
  assertRefused(
    boot({ GEO_PROVIDER: "mapbox", MAPBOX_ACCESS_TOKEN: undefined }),
    "MAPBOX_ACCESS_TOKEN is required when GEO_PROVIDER=mapbox",
  );
});

test("a credential gap is fatal in staging too (not just production)", () => {
  assertRefused(
    boot({ APP_ENV: "staging", PAYMENTS_PROVIDER: "paystack", PAYSTACK_SECRET_KEY: undefined }),
    "PAYSTACK_SECRET_KEY is required when PAYMENTS_PROVIDER=paystack",
  );
});

test("an unpinned TRUST_PROXY in production is a warning, not a fatal error", () => {
  const result = boot({ TRUST_PROXY: "true" });
  assert.equal(result.code, 0, `expected exit 0, got ${result.code}\n${result.stderr}`);
  assert.match(result.stderr, /TRUST_PROXY=true trusts every hop/);
  assert.doesNotMatch(result.stderr, /refused to start/i);
});

test("an unsigned error-tracking sink is a warning, not a fatal error", () => {
  const result = boot({ ERROR_TRACKING_SECRET: undefined });
  assert.equal(result.code, 0, `expected exit 0, got ${result.code}\n${result.stderr}`);
  assert.match(result.stderr, /ERROR_TRACKING_SECRET is unset/);
  assert.doesNotMatch(result.stderr, /refused to start/i);
});

test("a deployed environment with no error sink is a warning, not fatal", () => {
  const result = boot({ ERROR_TRACKING_WEBHOOK_URL: undefined, ERROR_TRACKING_SECRET: undefined });
  assert.equal(result.code, 0, `expected exit 0, got ${result.code}\n${result.stderr}`);
  assert.match(result.stderr, /not shipped to an error tracker/);
  assert.doesNotMatch(result.stderr, /refused to start/i);
});

// --- Presentation / demo mode (APP_MODE) -----------------------------------
// The single most important safety property: a demo build can never be mistaken
// for — or silently weaken — the live path.

test("Presentation Mode refuses to start in production", () => {
  assertRefused(
    boot({ APP_MODE: "presentation" }),
    "APP_MODE=presentation must never run in production",
  );
});

test("Presentation Mode refuses to start in production even when only NODE_ENV=production", () => {
  assertRefused(
    boot({ APP_ENV: "local", NODE_ENV: "production", APP_MODE: "presentation" }),
    "APP_MODE=presentation must never run in production",
  );
});

test("Presentation Mode boots cleanly in a non-production environment", () => {
  const result = boot({ NODE_ENV: "development", APP_ENV: "local", APP_MODE: "presentation" });
  assert.equal(result.code, 0, `expected exit 0, got ${result.code}\n${result.stderr}`);
  assert.doesNotMatch(result.stderr, /refused to start/i);
});

test("Presentation Mode never treats a missing live credential as fatal", () => {
  const result = boot({
    NODE_ENV: "development",
    APP_ENV: "local",
    APP_MODE: "presentation",
    PAYMENTS_PROVIDER: "paystack",
    PAYSTACK_SECRET_KEY: undefined,
    NOTIFICATIONS_PROVIDER: "twilio",
  });
  assert.equal(result.code, 0, `expected exit 0, got ${result.code}\n${result.stderr}`);
  assert.doesNotMatch(result.stderr, /refused to start/i);
  // The live selections are ignored, and that overriding is surfaced.
  assert.match(result.stderr, /APP_MODE=presentation ignores live payments/);
});

test("a missing APP_MODE is never interpreted as Presentation Mode", () => {
  const result = boot({ NODE_ENV: "development", APP_ENV: "local", APP_MODE: undefined });
  assert.equal(result.code, 0, `expected exit 0, got ${result.code}\n${result.stderr}`);
  assert.doesNotMatch(result.stderr, /APP_MODE=presentation/);
});

test("the production local-storage guard still stands (no silent fallback)", () => {
  // Regression guard: even with Presentation Mode off, local storage is refused.
  assertRefused(
    boot({ OBJECT_STORAGE_DRIVER: "local" }),
    "OBJECT_STORAGE_DRIVER must not be 'local' in production",
  );
});
