import fp from "fastify-plugin";
import { createPrismaClient, type PrismaClient } from "@abuja/db";

declare module "fastify" {
  interface FastifyInstance {
    prisma: PrismaClient;
  }
}

/**
 * One Prisma client per process, connected on boot and closed on shutdown.
 */
export const prismaPlugin = fp(async (app) => {
  const prisma = createPrismaClient();
  await prisma.$connect();
  app.decorate("prisma", prisma);
  app.addHook("onClose", async () => {
    await prisma.$disconnect();
  });
});
