import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { parseOrThrow } from "../../lib/http.js";

const querySchema = z.object({
  entityType: z.string().optional(),
  entityId: z.string().optional(),
  action: z.string().optional(),
  actorUserId: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().optional(),
});

/** Inspectable, append-only audit trail (brief §10.6). */
export async function auditRoutes(app: FastifyInstance) {
  app.get(
    "/v1/admin/audit-events",
    { preHandler: app.requirePermission("audit:read") },
    async (request, reply) => {
      const query = parseOrThrow(querySchema, request.query);
      const events = await app.prisma.auditEvent.findMany({
        where: {
          ...(query.entityType ? { entityType: query.entityType } : {}),
          ...(query.entityId ? { entityId: query.entityId } : {}),
          ...(query.action ? { action: query.action } : {}),
          ...(query.actorUserId ? { actorUserId: query.actorUserId } : {}),
        },
        orderBy: { createdAt: "desc" },
        take: query.limit + 1,
        ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      });

      const hasMore = events.length > query.limit;
      const page = hasMore ? events.slice(0, query.limit) : events;
      return reply.send({
        items: page,
        nextCursor: hasMore ? page[page.length - 1]?.id ?? null : null,
      });
    },
  );
}
