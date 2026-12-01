import fp from "fastify-plugin";
import type { BackgroundJob } from "@abuja/db";
import { env } from "../env.js";
import { enqueueJob, type EnqueueInput } from "../lib/jobs/queue.js";
import { createJobRunner, type JobRunner } from "../lib/jobs/worker.js";
import { jobRegistry } from "../lib/jobs/handlers.js";

/**
 * Background-job runtime (Workstream B). Decorates the app with a queue handle
 * and a worker runner, starts the polling worker on boot (unless disabled) and
 * stops it cleanly on shutdown so no tick is left half-finished.
 */

declare module "fastify" {
  interface FastifyInstance {
    jobs: {
      enqueue: (input: EnqueueInput) => Promise<BackgroundJob>;
      runner: JobRunner;
      /** Drain one batch of due jobs — used by tests and the admin console. */
      runOnce: () => Promise<number>;
      registry: typeof jobRegistry;
    };
  }
}

export const jobsPlugin = fp(async (app) => {
  const runner = createJobRunner(app, jobRegistry, {
    pollIntervalMs: env.JOBS_POLL_INTERVAL_MS,
    concurrency: env.JOBS_CONCURRENCY,
  });

  app.decorate("jobs", {
    enqueue: (input: EnqueueInput) => enqueueJob(app, input),
    runner,
    runOnce: () => runner.runOnce(),
    registry: jobRegistry,
  });

  if (env.JOBS_WORKER_ENABLED) {
    app.addHook("onReady", async () => {
      await runner.ensureRecurring();
      runner.start();
    });
  }

  app.addHook("onClose", async () => {
    await runner.stop();
  });
});
