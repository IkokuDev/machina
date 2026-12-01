import fp from "fastify-plugin";
import { createMetrics, type AppMetrics } from "../lib/metrics/index.js";

/**
 * Metrics plugin (Workstream H). Decorates the app with the metric registry and
 * records HTTP traffic automatically.
 *
 * The route label uses the *route pattern* (`request.routeOptions.url`), not the
 * resolved URL, so `/v1/bookings/abc` and `/v1/bookings/def` collapse to one
 * series. Unmatched requests (404s) share an `unmatched` label rather than
 * echoing an attacker-controlled path into the metric set.
 */
declare module "fastify" {
  interface FastifyInstance {
    metrics: AppMetrics;
  }
}

export const metricsPlugin = fp(async (app) => {
  const metrics = createMetrics();
  app.decorate("metrics", metrics);

  app.addHook("onResponse", async (request, reply) => {
    const route = request.routeOptions?.url ?? "unmatched";
    const method = request.method;
    metrics.httpRequests.inc({ method, route, status: String(reply.statusCode) });
    metrics.httpDuration.observe({ method, route }, reply.elapsedTime / 1000);
  });
});
