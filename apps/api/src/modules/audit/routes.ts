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

/**
 * Funnel events a client is allowed to report itself (UX correction §8). These
 * are the interactions that only exist in the browser (a viewed page, a step
 * advanced, a card tapped); everything with a server-side mutation is emitted
 * by the API instead to keep the funnel single-sourced.
 */
const CLIENT_EVENTS = [
  "sign_up_viewed",
  "sign_up_abandoned",
  "order_builder_started",
  "builder_step_completed",
  "draft_resumed_after_auth",
  "machine_selected",
  "operator_selected",
  "operator_comparison_used",
  "pdi_selected",
  "delivery_selected",
  "final_price_viewed",
  "quote_requested",
] as const;

const clientEventSchema = z.object({
  event: z.enum(CLIENT_EVENTS),
  cityId: z.string().min(1).nullable().optional(),
  properties: z.record(z.string(), z.unknown()).optional(),
});

/** Inspectable, append-only audit trail (brief §10.6) + client funnel intake. */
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

  /**
   * Client funnel intake. Authenticated when a session is present so the event
   * is attributed, but anonymous pre-signup views (`sign_up_viewed`) are also
   * accepted — that is precisely the top of the funnel we need to measure.
   */
  app.post(
    "/v1/analytics/events",
    { config: { rateLimit: { max: 120, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const input = parseOrThrow(clientEventSchema, request.body);
      let auth: Awaited<ReturnType<typeof app.loadAuthContext>> | null = null;
      try {
        auth = await app.loadAuthContext(request);
      } catch {
        auth = null;
      }

      await app.track.event({
        event: input.event,
        actorUserId: auth?.userId ?? null,
        organisationId: auth?.organisationIds[0] ?? null,
        cityId: input.cityId ?? null,
        properties: input.properties,
      });

      return reply.code(202).send({ ok: true });
    },
  );
}
