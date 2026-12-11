import { randomUUID } from "node:crypto";
import Fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import { corsOrigins, env, isAllowedOrigin, isProduction, trustProxy } from "./env.js";
import { tracingPlugin } from "./plugins/tracing.js";
import { prismaPlugin } from "./plugins/prisma.js";
import { metricsPlugin } from "./plugins/metrics.js";
import { auditPlugin } from "./plugins/audit.js";
import { flagsPlugin } from "./plugins/flags.js";
import { authPlugin } from "./plugins/auth.js";
import { errorTrackingPlugin } from "./plugins/error-tracking.js";
import { errorHandlerPlugin } from "./plugins/errors.js";
import { jobsPlugin } from "./plugins/jobs.js";
import { healthRoutes } from "./modules/health/routes.js";
import { observabilityRoutes } from "./modules/observability/routes.js";
import { identityRoutes } from "./modules/identity/routes.js";
import { locationRoutes } from "./modules/locations/routes.js";
import { catalogueRoutes } from "./modules/catalogue/routes.js";
import { machineRoutes } from "./modules/machines/routes.js";
import { supplyRoutes } from "./modules/supply/routes.js";
import { onboardingRoutes } from "./modules/onboarding/routes.js";
import { directoryRoutes } from "./modules/directory/routes.js";
import { quoteRoutes } from "./modules/quotes/routes.js";
import { bookingRoutes } from "./modules/bookings/routes.js";
import { operationsRoutes } from "./modules/operations/routes.js";
import { auditRoutes } from "./modules/audit/routes.js";
import { paymentRoutes } from "./modules/payments/routes.js";
import { reportingRoutes } from "./modules/reporting/routes.js";
import { jobsRoutes } from "./modules/jobs/routes.js";
import { adminRoutes } from "./modules/admin/routes.js";
import { flagRoutes } from "./modules/flags/routes.js";
import { pilotRoutes } from "./modules/pilot/routes.js";
import { approvalRoutes } from "./modules/approvals/routes.js";
import { ledgerRoutes } from "./modules/ledger/routes.js";
import { reconciliationRoutes } from "./modules/reconciliation/routes.js";
import { miningRoutes } from "./modules/mining/routes.js";
import { organisationRoutes } from "./modules/organisations/routes.js";
import { financeRoutes } from "./modules/finance/routes.js";

/**
 * Compose the modular monolith. Each domain module registers its own routes;
 * shared concerns (persistence, auth, audit, errors) are cross-cutting plugins.
 * Extracted into a factory so tests can build an isolated instance.
 */
export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    // Correlation IDs: honour an inbound x-request-id (gateway/client) or mint one
    // so every log line, error envelope, audit row and webhook trace shares an id.
    genReqId: (req) => {
      const header = req.headers["x-request-id"];
      if (typeof header === "string" && header.length > 0 && header.length <= 128) return header;
      return randomUUID();
    },
    logger: {
      level: env.LOG_LEVEL,
      redact: {
        paths: [
          "req.headers.authorization",
          "req.headers.cookie",
          "req.headers['x-api-key']",
          "res.headers['set-cookie']",
          "*.password",
          "*.otp",
          "*.token",
          "*.accessToken",
          "*.refreshToken",
          "*.secret",
          "*.dataBase64",
        ],
        remove: true,
      },
      ...(isProduction
        ? {}
        : {
            transport: {
              target: "pino-pretty",
              options: { translateTime: "HH:MM:ss", ignore: "pid,hostname" },
            },
          }),
    },
    // Driven by TRUST_PROXY so the rate-limit key reflects the real topology
    // rather than trusting a client-forgeable X-Forwarded-For (Workstream A/P0).
    trustProxy,
  });

  // Surface the correlation id on every response so clients and support can quote
  // it, and bind it into the request-scoped logger.
  app.addHook("onRequest", async (request, reply) => {
    reply.header("x-request-id", request.id);
  });

  // Preserve the raw JSON body so payment webhooks can be signature-verified.
  app.addContentTypeParser("application/json", { parseAs: "string" }, (request, body, done) => {
    const raw = typeof body === "string" ? body : body.toString("utf8");
    request.rawBody = raw;
    if (raw.length === 0) {
      done(null, {});
      return;
    }
    try {
      done(null, JSON.parse(raw));
    } catch (err) {
      done(err as Error, undefined);
    }
  });

  // SMS providers post form-encoded bodies by default. Accept them (and keep the
  // raw body) so the inbound check-in webhook can HMAC-verify what arrived.
  app.addContentTypeParser(
    "application/x-www-form-urlencoded",
    { parseAs: "string" },
    (request, body, done) => {
      const raw = typeof body === "string" ? body : body.toString("utf8");
      request.rawBody = raw;
      const parsed: Record<string, string> = {};
      for (const [key, value] of new URLSearchParams(raw)) parsed[key] = value;
      done(null, parsed);
    },
  );

  await app.register(helmet, { contentSecurityPolicy: false });
  // CORS: match the request Origin against the configured allow-list as exact
  // origins (protocol + host + port), never a wildcard — so a credentialed,
  // authenticated cross-origin request can only be answered for a configured
  // web origin. An unknown origin gets no CORS headers (the browser blocks it),
  // and a request with no Origin (same-origin, curl, server-to-server) passes
  // through without an Access-Control-Allow-Origin header. Sharing the same
  // `isAllowedOrigin` kernel the startup guard uses keeps config and behaviour
  // in lockstep.
  await app.register(cors, {
    origin: (origin, callback) => {
      callback(null, !origin || isAllowedOrigin(origin, corsOrigins));
    },
    credentials: true,
  });
  // Opt-in rate limiting: only routes that declare a `rateLimit` config are limited.
  await app.register(rateLimit, { global: false });

  // Tracing first so every later hook/handler sees request.traceId/spanId.
  await app.register(tracingPlugin);
  await app.register(prismaPlugin);
  await app.register(metricsPlugin);
  await app.register(auditPlugin);
  await app.register(flagsPlugin);
  await app.register(authPlugin);
  // The error tracker must exist before the error handler that reports into it.
  await app.register(errorTrackingPlugin);
  await app.register(errorHandlerPlugin);
  // Background-job runtime (queue + optional embedded worker).
  await app.register(jobsPlugin);

  await app.register(healthRoutes);
  await app.register(observabilityRoutes);
  await app.register(identityRoutes);
  await app.register(locationRoutes);
  await app.register(catalogueRoutes);
  await app.register(machineRoutes);
  await app.register(supplyRoutes);
  await app.register(onboardingRoutes);
  await app.register(directoryRoutes);
  await app.register(quoteRoutes);
  await app.register(bookingRoutes);
  await app.register(operationsRoutes);
  await app.register(auditRoutes);
  await app.register(paymentRoutes);
  await app.register(reportingRoutes);
  await app.register(jobsRoutes);
  await app.register(adminRoutes);
  await app.register(flagRoutes);
  await app.register(pilotRoutes);
  // Admin-controls hardening: maker-checker, internal ledger, reconciliation.
  await app.register(approvalRoutes);
  await app.register(ledgerRoutes);
  await app.register(reconciliationRoutes);
  // Mining operating vertical (additive; construction routes above untouched).
  await app.register(miningRoutes);
  // Customer-organisation workspace & multi-user accounts (additive).
  await app.register(organisationRoutes);
  // Admin financial control centre + pricing rules + safe operational controls
  // (audit remediation; additive over the existing ledger/payout/reconciliation).
  await app.register(financeRoutes);

  app.get("/", async () => ({
    service: env.SERVICE_NAME,
    version: env.APP_VERSION,
    commit: env.APP_COMMIT,
    appMode: env.APP_MODE,
    docs: "/health",
  }));

  return app;
}
