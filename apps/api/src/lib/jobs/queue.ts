import type { FastifyInstance } from "fastify";
import { Prisma, type BackgroundJob, type JobStatus } from "@abuja/db";
import { computeBackoffMs, type BackoffOptions } from "./backoff.js";

/**
 * The durable job store (Workstream B). Every mutation works against the
 * `background_job` table, never process memory, so work survives restarts.
 *
 * Claiming is optimistic rather than `SELECT … FOR UPDATE SKIP LOCKED`: we read
 * the due jobs and then `updateMany` each one guarded on `status = PENDING`.
 * Exactly one worker wins each race, which is sufficient at pilot scale and
 * keeps the query portable and easy to reason about.
 */

export interface EnqueueInput {
  type: string;
  payload?: Record<string, unknown>;
  queue?: string;
  runAt?: Date;
  priority?: number;
  maxAttempts?: number;
  /** When set, a duplicate enqueue returns the existing job instead of a new one. */
  idempotencyKey?: string;
}

function isUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}

const toJson = (value: Record<string, unknown> | undefined): Prisma.InputJsonValue | undefined =>
  value === undefined ? undefined : (value as Prisma.InputJsonValue);

/** Enqueue a job. With an `idempotencyKey`, duplicates are absorbed. */
export async function enqueueJob(app: FastifyInstance, input: EnqueueInput): Promise<BackgroundJob> {
  try {
    return await app.prisma.backgroundJob.create({
      data: {
        queue: input.queue ?? "default",
        type: input.type,
        payloadJson: toJson(input.payload),
        runAt: input.runAt ?? new Date(),
        priority: input.priority ?? 0,
        maxAttempts: input.maxAttempts ?? 5,
        idempotencyKey: input.idempotencyKey,
      },
    });
  } catch (err) {
    if (input.idempotencyKey && isUniqueViolation(err)) {
      const existing = await app.prisma.backgroundJob.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
      });
      if (existing) return existing;
    }
    throw err;
  }
}

/** Atomically claim up to `limit` due jobs for this worker. */
export async function claimDueJobs(
  app: FastifyInstance,
  opts: { workerId: string; limit: number },
): Promise<BackgroundJob[]> {
  const due = await app.prisma.backgroundJob.findMany({
    where: { status: "PENDING", runAt: { lte: new Date() } },
    orderBy: [{ priority: "desc" }, { runAt: "asc" }],
    take: opts.limit,
  });

  const claimed: BackgroundJob[] = [];
  for (const job of due) {
    const now = new Date();
    const res = await app.prisma.backgroundJob.updateMany({
      where: { id: job.id, status: "PENDING" },
      data: {
        status: "RUNNING",
        attempts: { increment: 1 },
        lockedAt: now,
        lockedBy: opts.workerId,
        startedAt: job.startedAt ?? now,
      },
    });
    if (res.count === 1) {
      claimed.push({ ...job, status: "RUNNING", attempts: job.attempts + 1, lockedAt: now, lockedBy: opts.workerId });
    }
  }
  return claimed;
}

/** Mark a job finished successfully and record its summary. */
export async function completeJob(
  app: FastifyInstance,
  id: string,
  result?: Record<string, unknown>,
): Promise<BackgroundJob> {
  return app.prisma.backgroundJob.update({
    where: { id },
    data: {
      status: "SUCCEEDED",
      finishedAt: new Date(),
      lockedAt: null,
      lockedBy: null,
      lastError: null,
      resultJson: toJson(result),
    },
  });
}

/**
 * Record a failed attempt. Schedules a backed-off retry while attempts remain,
 * otherwise moves the job to `DEAD_LETTER` for a human to inspect.
 */
export async function failJob(
  app: FastifyInstance,
  job: BackgroundJob,
  error: unknown,
  backoff?: BackoffOptions,
): Promise<BackgroundJob> {
  const message = error instanceof Error ? error.message : String(error);
  const exhausted = job.attempts >= job.maxAttempts;
  return app.prisma.backgroundJob.update({
    where: { id: job.id },
    data: exhausted
      ? { status: "DEAD_LETTER", finishedAt: new Date(), lockedAt: null, lockedBy: null, lastError: message }
      : {
          status: "PENDING",
          runAt: new Date(Date.now() + computeBackoffMs(job.attempts, backoff)),
          lockedAt: null,
          lockedBy: null,
          lastError: message,
        },
  });
}

/** Return jobs whose worker died mid-run back to the queue. */
export async function reclaimStaleJobs(
  app: FastifyInstance,
  opts: { staleAfterMs: number },
): Promise<number> {
  const cutoff = new Date(Date.now() - opts.staleAfterMs);
  const res = await app.prisma.backgroundJob.updateMany({
    where: { status: "RUNNING", lockedAt: { lt: cutoff } },
    data: {
      status: "PENDING",
      lockedAt: null,
      lockedBy: null,
      lastError: "reclaimed after worker lock expired",
    },
  });
  return res.count;
}

/** Manually re-queue a terminal job (dead-letter / failed / cancelled). */
export async function retryJob(app: FastifyInstance, id: string): Promise<BackgroundJob | null> {
  const job = await app.prisma.backgroundJob.findUnique({ where: { id } });
  if (!job) return null;
  return app.prisma.backgroundJob.update({
    where: { id },
    data: {
      status: "PENDING",
      runAt: new Date(),
      attempts: 0,
      maxAttempts: Math.max(job.maxAttempts, job.attempts + 1),
      lockedAt: null,
      lockedBy: null,
      lastError: null,
      finishedAt: null,
    },
  });
}

/** Cancel a job that has not started, or a terminal one that will not be retried. */
export async function cancelJob(app: FastifyInstance, id: string): Promise<BackgroundJob | null> {
  const job = await app.prisma.backgroundJob.findUnique({ where: { id } });
  if (!job) return null;
  if (job.status === "RUNNING") return null;
  return app.prisma.backgroundJob.update({
    where: { id },
    data: { status: "CANCELLED", finishedAt: new Date(), lockedAt: null, lockedBy: null },
  });
}

export interface ListJobsFilter {
  status?: JobStatus;
  type?: string;
  queue?: string;
  limit?: number;
}

export async function listJobs(app: FastifyInstance, filter: ListJobsFilter): Promise<BackgroundJob[]> {
  return app.prisma.backgroundJob.findMany({
    where: { status: filter.status, type: filter.type, queue: filter.queue },
    orderBy: [{ createdAt: "desc" }],
    take: filter.limit ?? 50,
  });
}

export async function getJob(app: FastifyInstance, id: string): Promise<BackgroundJob | null> {
  return app.prisma.backgroundJob.findUnique({ where: { id } });
}

/** Counts per status, for the command-centre header. */
export async function jobStats(app: FastifyInstance): Promise<Record<string, number>> {
  const grouped = await app.prisma.backgroundJob.groupBy({ by: ["status"], _count: { _all: true } });
  const stats: Record<string, number> = {};
  for (const row of grouped) stats[row.status] = row._count._all;
  return stats;
}
