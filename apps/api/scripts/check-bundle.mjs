#!/usr/bin/env node
/**
 * Post-build guard: the compiled API bundle must actually *boot*.
 *
 * `tsup` happily emits an ESM bundle that inlines a CommonJS dependency and
 * throws "Dynamic require of \"fs\" is not supported" the moment the process
 * starts — a failure the type-checker and the bundler both miss. That shipped
 * once, so this check starts `dist/server.js` against an intentionally
 * unreachable database and asserts the process gets *past module loading*: it
 * must fail on the database connection (or, if one were reachable, report that
 * it is listening) rather than on a module/require error.
 *
 * Exit code 0 = the bundle boots; 1 = it does not.
 */
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const apiRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const entry = resolve(apiRoot, "dist/server.js");

// A production posture with placeholder providers, pointed at a port that can
// never be PostgreSQL, so the app reaches the DB and stops there.
const env = {
  ...process.env,
  NODE_ENV: "production",
  APP_ENV: "staging",
  JWT_SECRET: "bundle-check-secret-value-not-a-placeholder",
  OTP_DEV_ECHO: "false",
  CORS_ORIGINS: "https://app.example.com",
  API_PUBLIC_URL: "https://api.example.com",
  PAYMENTS_PROVIDER: "paystack",
  PAYSTACK_SECRET_KEY: "sk_test_bundle_check",
  NOTIFICATIONS_PROVIDER: "twilio",
  TWILIO_ACCOUNT_SID: "ACbundlecheck",
  TWILIO_AUTH_TOKEN: "bundle-check",
  OBJECT_STORAGE_DRIVER: "s3",
  S3_BUCKET: "bundle-check",
  S3_ACCESS_KEY_ID: "bundle-check",
  S3_SECRET_ACCESS_KEY: "bundle-check",
  GEO_PROVIDER: "manual",
  JOBS_WORKER_ENABLED: "false",
  API_PORT: "49221",
  DATABASE_URL: "postgresql://bundle:check@127.0.0.1:1/bundle_check",
};

const MODULE_ERROR = /Dynamic require of|did not initialize yet|Cannot find module|ERR_MODULE_NOT_FOUND|ERR_REQUIRE_ESM/;
const BOOTED = /Can't reach database server|PrismaClientInitializationError|P1001|Server listening|API ready/;

const child = spawn(process.execPath, [entry], { env, stdio: ["ignore", "pipe", "pipe"] });

let output = "";
child.stdout.on("data", (d) => (output += d));
child.stderr.on("data", (d) => (output += d));

const timeout = setTimeout(() => child.kill("SIGKILL"), 30_000);

child.on("close", (code) => {
  clearTimeout(timeout);

  if (MODULE_ERROR.test(output)) {
    console.error("FAIL  the built bundle threw a module-load error:\n");
    console.error(output.trim());
    process.exit(1);
  }
  if (BOOTED.test(output)) {
    console.log(`PASS  dist/server.js booted (exited ${code}); it failed on the database, as expected`);
    process.exit(0);
  }

  console.error("FAIL  the built bundle neither booted nor reported a database error:\n");
  console.error(output.trim() || "(no output)");
  process.exit(1);
});
