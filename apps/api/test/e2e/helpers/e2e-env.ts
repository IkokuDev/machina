import EmbeddedPostgres from "embedded-postgres";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { FastifyInstance } from "fastify";

/**
 * Self-contained end-to-end environment (brief §7 "End-to-end tests").
 *
 * Boots a throwaway embedded PostgreSQL cluster, applies the real Prisma
 * migrations, runs the real seed, and builds the real application via the same
 * `buildApp()` factory production uses. No Docker, no external services.
 */

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../../../../..");
const dbPackageDir = join(repoRoot, "packages/db");

const PG_PORT = Number(process.env.E2E_PG_PORT ?? 5455);
const DB_NAME = "abuja_e2e";

export interface E2EEnv {
  app: FastifyInstance;
  databaseUrl: string;
  stop: () => Promise<void>;
}

function run(cmd: string, args: string[], cwd: string) {
  execFileSync(cmd, args, { cwd, env: process.env, stdio: "pipe" });
}

export async function startE2EEnv(): Promise<E2EEnv> {
  const dataDir = mkdtempSync(join(tmpdir(), "abuja-e2e-pg-"));
  const uploadsDir = mkdtempSync(join(tmpdir(), "abuja-e2e-uploads-"));
  const pg = new EmbeddedPostgres({
    databaseDir: dataDir,
    user: "abuja",
    password: "abuja",
    port: PG_PORT,
    persistent: false,
  });

  const databaseUrl = `postgresql://abuja:abuja@localhost:${PG_PORT}/${DB_NAME}?schema=public`;

  // env.ts parses process.env at import time, so every value the app needs must
  // be present before the dynamic imports below.
  process.env.DATABASE_URL = databaseUrl;
  process.env.APP_ENV = "local";
  process.env.NODE_ENV = "test";
  process.env.OTP_DEV_ECHO = "true";
  process.env.JWT_SECRET = process.env.JWT_SECRET ?? "e2e-test-secret-value-0123456789";
  process.env.PAYMENTS_PROVIDER = "mock";
  process.env.NOTIFICATIONS_PROVIDER = "console";
  process.env.OBJECT_STORAGE_DRIVER = "local";
  process.env.UPLOADS_DIR = uploadsDir;
  process.env.API_PUBLIC_URL = "http://localhost:4000";
  process.env.WEB_PUBLIC_URL = "http://localhost:3000";
  process.env.CORS_ORIGINS = "http://localhost:3000";
  process.env.LOG_LEVEL = "error";
  // Keep the polling worker out of the way; tests drive the queue explicitly
  // via `app.jobs.runOnce()` so job timing is deterministic.
  process.env.JOBS_WORKER_ENABLED = "false";
  // Keep the seed to reference data only: no opt-in demo personas or demo
  // operations (which would pre-create live bookings that reserve shared
  // resources and consume the pilot concurrency cap).
  process.env.SEED_DEMO_PERSONAS = "false";

  try {
    await pg.initialise();
    await pg.start();
    await pg.createDatabase(DB_NAME).catch(() => undefined);

    // Apply the migrations that ship with the repo (never `db push`).
    run("pnpm", ["exec", "prisma", "migrate", "deploy", "--schema", "prisma/schema.prisma"], dbPackageDir);
    // Deterministic pilot seed (Abuja demo supplier, machines, operators, lowbed, technician).
    run("pnpm", ["exec", "tsx", "prisma/seed.ts"], dbPackageDir);

    const { buildApp } = await import("../../../src/app.js");
    const app = await buildApp();
    await app.ready();

    return {
      app,
      databaseUrl,
      stop: async () => {
        await app.close().catch(() => undefined);
        await pg.stop().catch(() => undefined);
        rmSync(dataDir, { recursive: true, force: true });
        rmSync(uploadsDir, { recursive: true, force: true });
      },
    };
  } catch (err) {
    await pg.stop().catch(() => undefined);
    rmSync(dataDir, { recursive: true, force: true });
    rmSync(uploadsDir, { recursive: true, force: true });
    throw err;
  }
}
