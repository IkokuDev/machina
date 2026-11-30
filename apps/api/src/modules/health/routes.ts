import type { FastifyInstance } from "fastify";

export async function healthRoutes(app: FastifyInstance) {
  app.get("/health", async (_request, reply) => {
    return reply.send({ status: "ok", uptimeSeconds: Math.round(process.uptime()) });
  });

  app.get("/health/ready", async (_request, reply) => {
    try {
      await app.prisma.$queryRaw`SELECT 1`;
      return reply.send({ status: "ready", database: "up" });
    } catch (err) {
      return reply
        .status(503)
        .send({ status: "not-ready", database: "down", error: (err as Error).message });
    }
  });
}
