import { PrismaClient } from "@prisma/client";

export * from "@prisma/client";

/**
 * The API creates exactly one client per process (see apps/api). This factory
 * exists so tests and scripts can spin up isolated clients.
 */
export function createPrismaClient(): PrismaClient {
  return new PrismaClient();
}

export const prisma = createPrismaClient();
