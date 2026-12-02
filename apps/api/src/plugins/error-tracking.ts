import fp from "fastify-plugin";
import { env } from "../env.js";
import { createErrorReporter, type ErrorReporter } from "../lib/error-tracking/index.js";

/**
 * Error-tracking plugin (Workstream H / §7). Decorates the app with the
 * reporting sink, wired to the build identity and the process metrics, so the
 * error handler can call `app.errorTracker.report(...)` without knowing how
 * delivery works. It is a no-op unless `ERROR_TRACKING_WEBHOOK_URL` is set.
 */
declare module "fastify" {
  interface FastifyInstance {
    errorTracker: ErrorReporter;
  }
}

export const errorTrackingPlugin = fp(async (app) => {
  const reporter = createErrorReporter({
    url: env.ERROR_TRACKING_WEBHOOK_URL ?? "",
    secret: env.ERROR_TRACKING_SECRET,
    identity: {
      source: env.SERVICE_NAME,
      appEnv: env.APP_ENV,
      version: env.APP_VERSION,
      commit: env.APP_COMMIT,
    },
    maxPerMinute: env.ERROR_TRACKING_MAX_PER_MIN,
    onDelivered: (ok) => app.metrics.errorReports.inc({ result: ok ? "delivered" : "rejected" }),
    onDrop: () => app.metrics.errorReports.inc({ result: "throttled" }),
    onError: (message, err) => {
      app.metrics.errorReports.inc({ result: "failed" });
      app.log.error({ err }, message);
    },
  });
  app.decorate("errorTracker", reporter);
});
