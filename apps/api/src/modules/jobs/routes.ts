import type { FastifyInstance } from "fastify";
import { conflict, notFound } from "@abuja/shared";
import { jsonSafe } from "../../lib/json.js";
import { parseOrThrow } from "../../lib/http.js";
import { cancelJob, getJob, jobStats, listJobs, retryJob } from "../../lib/jobs/queue.js";
import { jobsQuerySchema } from "./schemas.js";

/**
 * Background-jobs command surface (Workstream B). Read the queue, inspect a
 * single job, then retry or cancel it — the minimum an operator needs to clear
 * a dead-letter without engineering help.
 */
export async function jobsRoutes(app: FastifyInstance) {
  app.get("/v1/admin/jobs", { preHandler: app.requirePermission("job:read") }, async (request, reply) => {
    const query = parseOrThrow(jobsQuerySchema, request.query ?? {});
    const [items, stats] = await Promise.all([listJobs(app, query), jobStats(app)]);
    return reply.send(jsonSafe({ items, stats }));
  });

  app.get("/v1/admin/jobs/types", { preHandler: app.requirePermission("job:read") }, async (_request, reply) => {
    const types = Object.entries(app.jobs.registry).map(([type, def]) => ({
      type,
      label: def.label,
      recurring: def.recurring ? def.recurring.intervalMs : null,
      defaultMaxAttempts: def.defaultMaxAttempts ?? null,
    }));
    return reply.send({ items: types });
  });

  app.get("/v1/admin/jobs/:id", { preHandler: app.requirePermission("job:read") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const job = await getJob(app, id);
    if (!job) throw notFound("Job not found");
    return reply.send(jsonSafe(job));
  });

  // Drain the queue immediately instead of waiting for the next poll.
  app.post("/v1/admin/jobs/run", { preHandler: app.requirePermission("job:manage") }, async (_request, reply) => {
    const processed = await app.jobs.runOnce();
    return reply.send({ processed });
  });

  app.post("/v1/admin/jobs/:id/retry", { preHandler: app.requirePermission("job:manage") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const job = await retryJob(app, id);
    if (!job) throw notFound("Job not found");
    await app.audit.record({
      actorUserId: request.auth?.userId,
      action: "job.retried",
      entityType: "BackgroundJob",
      entityId: job.id,
      after: { type: job.type, status: job.status },
      sourceChannel: "API",
      requestId: request.id,
    });
    return reply.send(jsonSafe(job));
  });

  app.post("/v1/admin/jobs/:id/cancel", { preHandler: app.requirePermission("job:manage") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const existing = await getJob(app, id);
    if (!existing) throw notFound("Job not found");
    if (existing.status === "RUNNING") throw conflict("A running job cannot be cancelled");

    const job = await cancelJob(app, id);
    if (!job) throw conflict("Job could not be cancelled");
    await app.audit.record({
      actorUserId: request.auth?.userId,
      action: "job.cancelled",
      entityType: "BackgroundJob",
      entityId: job.id,
      after: { type: job.type, status: job.status },
      sourceChannel: "API",
      requestId: request.id,
    });
    return reply.send(jsonSafe(job));
  });
}
