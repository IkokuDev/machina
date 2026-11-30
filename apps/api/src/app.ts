import Fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import { corsOrigins, env, isProduction } from "./env.js";
import { prismaPlugin } from "./plugins/prisma.js";
import { auditPlugin } from "./plugins/audit.js";
import { authPlugin } from "./plugins/auth.js";
import { errorHandlerPlugin } from "./plugins/errors.js";
import { healthRoutes } from "./modules/health/routes.js";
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

/**
 * Compose the modular monolith. Each domain module registers its own routes;
 * shared concerns (persistence, auth, audit, errors) are cross-cutting plugins.
 * Extracted into a factory so tests can build an isolated instance.
 */
export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: env.LOG_LEVEL,
      ...(isProduction
        ? {}
        : {
            transport: {
              target: "pino-pretty",
              options: { translateTime: "HH:MM:ss", ignore: "pid,hostname" },
            },
          }),
    },
    trustProxy: true,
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

  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(cors, { origin: corsOrigins, credentials: true });
  // Opt-in rate limiting: only routes that declare a `rateLimit` config are limited.
  await app.register(rateLimit, { global: false });

  await app.register(prismaPlugin);
  await app.register(auditPlugin);
  await app.register(authPlugin);
  await app.register(errorHandlerPlugin);

  await app.register(healthRoutes);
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

  app.get("/", async () => ({
    service: "abuja-machinery-api",
    version: "0.1.0",
    docs: "/health",
  }));

  return app;
}
