import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { BackgroundJob } from "@abuja/db";
import { claimDueJobs, completeJob, enqueueJob, failJob, reclaimStaleJobs } from "./queue.js";
import { jobRegistry } from "./handlers.js";
import type { JobRegistry } from "./types.js";

/**
 * The in-process job worker (Workstream B). It polls the durable queue, claims
 * due jobs atomically, runs each handler with a timeout, and records the
 * outcome. It is deliberately small: durability lives in the database, not here,
 * so a worker crash only ever delays work — it never loses it.
 */

export interface WorkerOptions {
  pollIntervalMs: number;
  concurrency: number;
  /** A RUNNING job older than this is assumed abandoned and requeued. */
  staleLockMs: number;
  /** Hard ceiling on a single handler invocation. */
  jobTimeoutMs: number;
}

export interface JobRunner {
  readonly workerId: string;
  /** Claim and run one batch of due jobs. Returns how many were processed. */
  runOnce: () => Promise<number>;
  /** Ensure exactly one job exists for every recurring type. */
  ensureRecurring: () => Promise<number>;
  start: () => void;
  stop: () => Promise<void>;
}

const DEFAULTS: WorkerOptions = {
  pollIntervalMs: 2_000,
  concurrency: 5,
  staleLockMs: 5 * 60_000,
  jobTimeoutMs: 60_000,
};

const ENSURE_RECURRING_EVERY_MS = 30_000;

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`job "${label}" timed out after ${ms}ms`)), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function createJobRunner(
  app: FastifyInstance,
  registry: JobRegistry = jobRegistry,
  options: Partial<WorkerOptions> = {},
): JobRunner {
  const opts: WorkerOptions = { ...DEFAULTS, ...options };
  const workerId = `${process.pid}-${randomUUID().slice(0, 8)}`;

  let timer: NodeJS.Timeout | null = null;
  let stopped = false;
  let running = false;
  let lastEnsure = 0;

  async function runOne(job: BackgroundJob): Promise<void> {
    const definition = registry[job.type];
    if (!definition) {
      // Unknown type: park it visibly instead of retrying forever.
      await app.prisma.backgroundJob.update({
        where: { id: job.id },
        data: {
          status: "DEAD_LETTER",
          finishedAt: new Date(),
          lockedAt: null,
          lockedBy: null,
          lastError: `no handler registered for type "${job.type}"`,
        },
      });
      app.metrics.jobsProcessed.inc({ type: job.type, result: "unhandled" });
      app.log.error({ jobId: job.id, type: job.type }, "no job handler registered");
      return;
    }

    const payload = (job.payloadJson ?? {}) as Record<string, unknown>;
    try {
      const result = await withTimeout(
        Promise.resolve(definition.handler({ app, job, payload, log: app.log })),
        opts.jobTimeoutMs,
        job.type,
      );
      // Recurring jobs re-arm themselves only after a successful run.
      if (definition.recurring) {
        await enqueueJob(app, {
          type: job.type,
          queue: job.queue,
          runAt: new Date(Date.now() + definition.recurring.intervalMs),
          maxAttempts: definition.defaultMaxAttempts ?? job.maxAttempts,
        });
      }
      await completeJob(app, job.id, (result as Record<string, unknown> | undefined) ?? undefined);
      app.metrics.jobsProcessed.inc({ type: job.type, result: "succeeded" });
    } catch (err) {
      app.log.warn({ err, jobId: job.id, type: job.type, attempt: job.attempts }, "background job failed");
      const updated = await failJob(app, job, err);
      app.metrics.jobsProcessed.inc({
        type: job.type,
        result: updated.status === "DEAD_LETTER" ? "dead_letter" : "failed",
      });
    }
  }

  async function runOnce(): Promise<number> {
    const jobs = await claimDueJobs(app, { workerId, limit: opts.concurrency });
    if (jobs.length > 0) await Promise.all(jobs.map((job) => runOne(job)));
    return jobs.length;
  }

  async function ensureRecurring(): Promise<number> {
    let created = 0;
    for (const [type, definition] of Object.entries(registry)) {
      if (!definition.recurring) continue;
      const live = await app.prisma.backgroundJob.count({
        where: { type, status: { in: ["PENDING", "RUNNING"] } },
      });
      if (live === 0) {
        await enqueueJob(app, { type, maxAttempts: definition.defaultMaxAttempts ?? 3 });
        created++;
      }
    }
    lastEnsure = Date.now();
    return created;
  }

  async function tick(): Promise<void> {
    if (stopped || running) return;
    running = true;
    try {
      await reclaimStaleJobs(app, { staleAfterMs: opts.staleLockMs });
      if (Date.now() - lastEnsure > ENSURE_RECURRING_EVERY_MS) await ensureRecurring();
      await runOnce();
    } catch (err) {
      app.log.error({ err }, "job worker tick failed");
    } finally {
      running = false;
    }
  }

  return {
    workerId,
    runOnce,
    ensureRecurring,
    start() {
      if (timer) return;
      stopped = false;
      app.log.info(
        { workerId, pollIntervalMs: opts.pollIntervalMs, concurrency: opts.concurrency },
        "job worker started",
      );
      void tick();
      timer = setInterval(() => void tick(), opts.pollIntervalMs);
      timer.unref();
    },
    async stop() {
      stopped = true;
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
      // Give an in-flight tick a bounded window to finish.
      const deadline = Date.now() + 5_000;
      while (running && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
    },
  };
}
