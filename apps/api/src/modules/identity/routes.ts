import type { FastifyInstance } from "fastify";
import { parseOrThrow } from "../../lib/http.js";
import { getCurrentUser, logoutSession, refreshSession, requestOtp, verifyOtp } from "./service.js";
import { refreshSchema, requestOtpSchema, verifyOtpSchema } from "./schemas.js";

export async function identityRoutes(app: FastifyInstance) {
  // Tight per-IP limits: these endpoints send money-free but abuse-prone SMS.
  const otpRateLimit = {
    rateLimit: { max: 5, timeWindow: "1 minute" },
  };

  app.post("/auth/request-otp", { config: otpRateLimit }, async (request, reply) => {
    const input = parseOrThrow(requestOtpSchema, request.body);
    const result = await requestOtp(app, input.phone);
    return reply.send(result);
  });

  app.post("/auth/verify-otp", { config: otpRateLimit }, async (request, reply) => {
    const input = parseOrThrow(verifyOtpSchema, request.body);
    const result = await verifyOtp(app, input);
    return reply.send(result);
  });

  app.post("/auth/refresh", async (request, reply) => {
    const input = parseOrThrow(refreshSchema, request.body);
    const tokens = await refreshSession(app, input.refreshToken);
    return reply.send(tokens);
  });

  app.post("/auth/logout", { preHandler: app.requireAuth }, async (request, reply) => {
    await logoutSession(app, request.auth!.sessionId);
    return reply.send({ ok: true });
  });

  app.get("/me", { preHandler: app.requireAuth }, async (request, reply) => {
    const user = await getCurrentUser(app, request.auth!.userId);
    return reply.send(user);
  });
}
