import { buildApp } from "./app.js";

/**
 * Dedicated background-worker process (Workstream B).
 *
 * Runs the same durable queue worker as the API but without an HTTP listener,
 * so it can be scaled, restarted or rolled out independently of the API. It
 * forces the worker on regardless of `JOBS_WORKER_ENABLED`, which only governs
 * whether the *API* process also hosts a worker.
 */
async function main() {
  const app = await buildApp();
  await app.ready();

  // `onReady` may already have started the worker; start() is idempotent.
  app.jobs.runner.start();

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, "worker shutting down");
    try {
      await app.close();
      process.exit(0);
    } catch (err) {
      app.log.error({ err }, "error during worker shutdown");
      process.exit(1);
    }
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("unhandledRejection", (reason) => {
    app.log.error({ err: reason }, "unhandled promise rejection");
  });
  process.on("uncaughtException", (err) => {
    app.log.fatal({ err }, "uncaught exception — shutting down");
    void shutdown("uncaughtException");
  });

  app.log.info({ workerId: app.jobs.runner.workerId, types: Object.keys(app.jobs.registry) }, "background worker ready");
}

void main();
