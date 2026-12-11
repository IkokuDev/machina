import type { FastifyInstance } from "fastify";
import { env, isPresentation, isProduction } from "../../env.js";
import { checkStorage } from "../../lib/objectstore/index.js";
import { getPaymentProvider } from "../../integrations/payments/index.js";
import { getNotificationProvider } from "../../integrations/notifications/index.js";

interface ComponentHealth {
  status: "up" | "down" | "degraded";
  detail?: string;
}

/**
 * A safe, non-secret deployment-compatibility summary for the liveness probe.
 * It intentionally carries only categories a deployer needs to confirm the
 * right build and wiring (never URLs, keys, account ids, bucket names or full
 * environment dumps). Anything an operator could use to fingerprint private
 * infrastructure is left out.
 */
function deploymentSummary() {
  return {
    apiVersion: "v1",
    storageDriver: isPresentation ? "synthetic" : env.OBJECT_STORAGE_DRIVER,
    workerMode: env.JOBS_WORKER_ENABLED ? "embedded" : "external",
    paymentsProvider: isProduction ? "live" : env.PAYMENTS_PROVIDER === "mock" ? "mock" : "live",
    notificationsProvider: isProduction ? "live" : env.NOTIFICATIONS_PROVIDER,
  };
}

/**
 * Health surface (Workstream A). `/health` is a cheap liveness probe for the
 * load balancer; `/health/ready` checks every external dependency the request
 * path relies on so an unhealthy dependency fails the deploy/traffic shift
 * rather than surfacing as user-visible errors.
 */
export async function healthRoutes(app: FastifyInstance) {
  app.get("/health", async (_request, reply) =>
    reply.send({
      status: "ok",
      service: env.SERVICE_NAME,
      appEnv: env.APP_ENV,
      appMode: env.APP_MODE,
      version: env.APP_VERSION,
      commit: env.APP_COMMIT,
      builtAt: env.APP_BUILD_TIME ?? null,
      uptimeSeconds: Math.round(process.uptime()),
      deployment: deploymentSummary(),
    }),
  );

  app.get("/health/ready", async (_request, reply) => {
    const components: Record<string, ComponentHealth> = {};

    try {
      await app.prisma.$queryRaw`SELECT 1`;
      components.database = { status: "up" };
    } catch (err) {
      components.database = { status: "down", detail: (err as Error).message };
    }

    const storage = await checkStorage();
    components.storage = storage.ok
      ? { status: "up", detail: storage.driver }
      : { status: "down", detail: storage.detail };

    // A mock/console provider is acceptable locally but flagged "degraded" so it
    // is visible in the dependency dashboard rather than silently trusted.
    const payments = getPaymentProvider();
    components.payments =
      payments.name === "mock" && !isProduction
        ? { status: "degraded", detail: "mock provider" }
        : { status: "up", detail: payments.name };

    const notifications = getNotificationProvider();
    components.notifications =
      notifications.name === "console" && !isProduction
        ? { status: "degraded", detail: "console provider" }
        : { status: "up", detail: notifications.name };

    // Geospatial driver (Workstream E). `manual` is a fully offline gazetteer;
    // a live provider is not probed here because its failures already degrade
    // to the offline estimate, so this reports which driver is active.
    components.maps =
      env.GEO_PROVIDER === "manual"
        ? { status: "up", detail: "manual (offline gazetteer)" }
        : { status: "up", detail: `${env.GEO_PROVIDER} provider` };

    // Durable job store (Workstream B). The request path does not depend on the
    // worker, so a backlog is "degraded" (visible, not fatal) while a store that
    // cannot be read is "down". A non-empty dead-letter set is a persistent
    // failure a human must drain, so it is surfaced the same way.
    try {
      const [pending, deadLettered] = await Promise.all([
        app.prisma.backgroundJob.count({ where: { status: "PENDING" } }),
        app.prisma.backgroundJob.count({ where: { status: "DEAD_LETTER" } }),
      ]);
      const healthy = pending === 0 && deadLettered === 0;
      components.queue = healthy
        ? { status: "up", detail: "0 pending, 0 dead-letter" }
        : { status: "degraded", detail: `${pending} pending, ${deadLettered} dead-letter` };
    } catch (err) {
      components.queue = { status: "down", detail: (err as Error).message };
    }

    // Worker visibility. When the embedded worker is enabled the API drains the
    // queue itself; when disabled a dedicated worker process is expected, which
    // this probe cannot observe from the API — flagged "degraded" so it is
    // visible rather than silently assumed healthy.
    components.worker = env.JOBS_WORKER_ENABLED
      ? { status: "up", detail: "embedded worker" }
      : { status: "degraded", detail: "external worker (not observable from the API)" };

    const ready = Object.values(components).every((c) => c.status !== "down");
    return reply.status(ready ? 200 : 503).send({
      status: ready ? "ready" : "not-ready",
      service: env.SERVICE_NAME,
      appEnv: env.APP_ENV,
      appMode: env.APP_MODE,
      version: env.APP_VERSION,
      commit: env.APP_COMMIT,
      components,
      checkedAt: new Date().toISOString(),
    });
  });
}
