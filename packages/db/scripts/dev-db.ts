/**
 * Dev-only database bootstrap.
 *
 * Boots an embedded PostgreSQL instance so the platform runs end-to-end on a
 * real Postgres without requiring root, Docker, or a system install. Production
 * and staging point DATABASE_URL at a managed Postgres instead — this script is
 * never used there.
 *
 *   pnpm db:start      # foreground; Ctrl+C to stop
 */
import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const port = Number(process.env.EMBEDDED_PG_PORT ?? 5433);
const dataDir = resolve(process.cwd(), process.env.EMBEDDED_PG_DATA_DIR ?? "./.pgdata");
const user = "abuja";
const password = "abuja";
const database = "abuja_mvp";

const pg = new EmbeddedPostgres({
  databaseDir: dataDir,
  user,
  password,
  port,
  persistent: true,
});

async function main() {
  console.log(`[dev-db] data dir: ${dataDir}`);
  if (!existsSync(resolve(dataDir, "PG_VERSION"))) {
    console.log("[dev-db] initialising new cluster…");
    await pg.initialise();
  } else {
    console.log("[dev-db] reusing existing cluster");
  }

  await pg.start();
  console.log(`[dev-db] postgres listening on 127.0.0.1:${port}`);

  try {
    await pg.createDatabase(database);
    console.log(`[dev-db] created database "${database}"`);
  } catch {
    console.log(`[dev-db] database "${database}" already present`);
  }

  console.log(
    `[dev-db] ready → postgresql://${user}:${password}@localhost:${port}/${database}?schema=public`,
  );
  console.log("[dev-db] press Ctrl+C to stop");
}

async function shutdown(signal: string) {
  console.log(`\n[dev-db] received ${signal}, stopping…`);
  try {
    await pg.stop();
  } finally {
    process.exit(0);
  }
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

main().catch((err) => {
  console.error("[dev-db] failed to start embedded postgres", err);
  process.exit(1);
});
