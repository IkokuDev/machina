import { timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { forbidden, notFound, unauthorized } from "@abuja/shared";
import { env } from "../../env.js";
import { jsonSafe } from "../../lib/json.js";
import { observabilitySignals, refreshQueueGauges } from "./service.js";

/**
 * Observability surface (Workstream H).
 *
 *  - `GET /metrics` — Prometheus text exposition for a scraper. Enabled by
 *    `METRICS_ENABLED`; when `METRICS_TOKEN` is set the scrape must present it as
 *    a bearer token (the usual pattern, since scrapers authenticate with a static
 *    secret rather than a user JWT).
 *  - `GET /v1/admin/observability` — the severity-scored operational board for
 *    platform staff, the HTTP counterpart of the exception queue.
 */

/** Constant-time compare so a scrape token cannot be recovered by timing. */
function tokenMatches(provided: string | undefined, expected: string): boolean {
  if (!provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function platformStaffOnly(request: FastifyRequest) {
  if (!request.auth?.isPlatformStaff) throw forbidden("Platform staff only");
}

export async function observabilityRoutes(app: FastifyInstance) {
  app.get("/metrics", async (request, reply) => {
    if (!env.METRICS_ENABLED) throw notFound("Metrics are disabled");
    if (env.METRICS_TOKEN) {
      const header = request.headers.authorization;
      const token = typeof header === "string" && header.startsWith("Bearer ") ? header.slice(7) : undefined;
      if (!tokenMatches(token, env.METRICS_TOKEN)) throw unauthorized("Invalid metrics token");
    }
    // Refresh derived gauges (queue depth) so a scrape and the in-app board read
    // the same numbers.
    await refreshQueueGauges(app);
    return reply.type("text/plain; version=0.0.4; charset=utf-8").send(app.metrics.render());
  });

  app.get(
    "/v1/admin/observability",
    { preHandler: [app.requirePermission("observability:read"), platformStaffOnly] },
    async (_request, reply) => {
      return reply.send(jsonSafe(await observabilitySignals(app)));
    },
  );
}
