import type { FastifyInstance } from "fastify";
import type { BackgroundJob } from "@abuja/db";

/** Everything a job handler is given. Handlers must be idempotent. */
export interface JobContext {
  app: FastifyInstance;
  job: BackgroundJob;
  payload: Record<string, unknown>;
  log: FastifyInstance["log"];
}

/** A handler may return a small summary that is stored on the job row. */
export type JobResult = Record<string, unknown>;

export interface JobDefinition {
  /** Short human label shown in the ops console. */
  label: string;
  handler: (ctx: JobContext) => Promise<JobResult | void>;
  /**
   * When set, the worker guarantees exactly one such job is scheduled at all
   * times: after a successful run it re-enqueues the next occurrence, and on
   * start-up it enqueues one if none is live. Used for periodic sweeps.
   */
  recurring?: { intervalMs: number };
  /** Retry ceiling applied when this type is enqueued without an explicit one. */
  defaultMaxAttempts?: number;
}

export type JobRegistry = Record<string, JobDefinition>;
