import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { notFound } from "@abuja/shared";
import { parseOrThrow } from "../../lib/http.js";
import { jsonSafe } from "../../lib/json.js";
import { toCursorPage } from "../../lib/pagination.js";
import { loadPiiResource, maskedPiiFor, simulatedDownloadUrl, toMaskedPiiView } from "../../lib/pii.js";
import {
  evaluateSuspiciousActions,
  exportAuditEvents,
  getAuditEvent,
  listAlerts,
  resolveAlert,
  searchAuditEvents,
} from "./service.js";

/**
 * Audit trail console + PII access endpoints.
 *
 * The audit trail is append-only — there is deliberately no update or delete
 * route. Every read is bounded and every privileged PII access (reveal or
 * download) requires an explicit reason and is itself audited.
 */

const AUDIT_SOURCES = ["ADMIN_UI", "API", "JOB", "WEBHOOK", "SYSTEM"] as const;
const AUDIT_OUTCOMES = ["SUCCESS", "FAILURE", "DENIED", "PENDING"] as const;

const searchQuerySchema = z.object({
  entityType: z.string().optional(),
  entityId: z.string().optional(),
  action: z.string().optional(),
  actorUserId: z.string().optional(),
  resourceType: z.string().optional(),
  resourceId: z.string().optional(),
  bookingId: z.string().optional(),
  paymentId: z.string().optional(),
  payoutId: z.string().optional(),
  refundId: z.string().optional(),
  outcome: z.enum(AUDIT_OUTCOMES).optional(),
  source: z.enum(AUDIT_SOURCES).optional(),
  providerReference: z.string().optional(),
  correlationId: z.string().optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().optional(),
});

const evaluateSchema = z.object({
  windowMinutes: z.coerce.number().int().min(1).max(1440).optional(),
  deniedCount: z.coerce.number().int().min(1).optional(),
  moneyAttemptCount: z.coerce.number().int().min(1).optional(),
  piiAccessCount: z.coerce.number().int().min(1).optional(),
  sensitiveVolumeCount: z.coerce.number().int().min(1).optional(),
  providerFailureCount: z.coerce.number().int().min(1).optional(),
});

const alertsQuerySchema = z.object({
  status: z.enum(["OPEN", "ACKNOWLEDGED", "RESOLVED"]).optional(),
  rule: z.string().optional(),
  actorUserId: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().optional(),
});

const resolveAlertSchema = z.object({ reason: z.string().min(3).max(500) });

/** A PII reveal/download must carry a reason; the access is logged. */
const piiAccessSchema = z.object({ reason: z.string().min(3).max(500) });

const piiParamsSchema = z.object({
  resourceType: z.string().min(1),
  resourceId: z.string().min(1),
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
  /**
   * Search the append-only trail. Indexed filters, cursor pagination, no
   * unbounded scan. An export is a separate, permission-gated, audited action.
   */
  app.get("/v1/admin/audit-events", { preHandler: app.requirePermission("audit:read") }, async (request, reply) => {
    const query = parseOrThrow(searchQuerySchema, request.query ?? {});
    const rows = await searchAuditEvents(app, query);
    const page = toCursorPage(rows, query.limit);
    return reply.send(
      jsonSafe({ items: page.items, nextCursor: page.nextCursor, appendOnly: true }),
    );
  });

  app.get("/v1/admin/audit-events/:id", { preHandler: app.requirePermission("audit:read") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const event = await getAuditEvent(app, id);
    return reply.send(jsonSafe(event));
  });

  /** Restricted, bounded export of the trail. Records its own audit event. */
  app.post("/v1/admin/audit-events/export", { preHandler: app.requirePermission("audit:export") }, async (request, reply) => {
    const query = parseOrThrow(searchQuerySchema, request.body ?? {});
    const result = await exportAuditEvents(app, request.auth!, query);
    return reply.send(jsonSafe(result));
  });

  // -------------------------------------------------------------------------
  // Suspicious-action alerts
  // -------------------------------------------------------------------------

  app.get("/v1/admin/alerts", { preHandler: app.requirePermission("audit:read") }, async (request, reply) => {
    const query = parseOrThrow(alertsQuerySchema, request.query ?? {});
    const rows = await listAlerts(app, query);
    const page = toCursorPage(rows, query.limit);
    return reply.send(jsonSafe({ items: page.items, nextCursor: page.nextCursor }));
  });

  /** Evaluate the deterministic rules on demand (also callable from a job). */
  app.post("/v1/admin/alerts/evaluate", { preHandler: app.requirePermission("audit:read") }, async (request, reply) => {
    const input = parseOrThrow(evaluateSchema, request.body ?? {});
    const result = await evaluateSuspiciousActions(app, request.auth!, input);
    return reply.send(jsonSafe(result));
  });

  app.post("/v1/admin/alerts/:id/resolve", { preHandler: app.requirePermission("audit:read") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = parseOrThrow(resolveAlertSchema, request.body ?? {});
    const alert = await resolveAlert(app, request.auth!, id, input.reason);
    return reply.send(jsonSafe(alert));
  });

  // -------------------------------------------------------------------------
  // PII access — masked by default, privileged reveal/download with a reason
  // -------------------------------------------------------------------------

  /** Masked view of a PII-bearing resource (safe to render in any list). */
  app.get(
    "/v1/admin/pii/:resourceType/:resourceId",
    { preHandler: app.requirePermission("audit:read") },
    async (request, reply) => {
      const params = parseOrThrow(piiParamsSchema, request.params ?? {});
      const view = await maskedPiiFor(app, params.resourceType, params.resourceId);
      return reply.send(jsonSafe(view));
    },
  );

  /**
   * Privileged reveal. Requires `pii:reveal` *and* a reason; the access is
   * recorded in the append-only audit trail before the value is returned. The
   * response is limited to the single requested resource.
   */
  app.post(
    "/v1/admin/pii/:resourceType/:resourceId/reveal",
    { preHandler: app.requirePermission("pii:reveal") },
    async (request, reply) => {
      const params = parseOrThrow(piiParamsSchema, request.params ?? {});
      const input = parseOrThrow(piiAccessSchema, request.body ?? {});
      const resource = await loadPiiResource(app, params.resourceType, params.resourceId);
      if (!resource) {
        await app.audit.record({
          actorUserId: request.auth!.userId,
          action: "pii.reveal_denied",
          resourceType: params.resourceType,
          resourceId: params.resourceId,
          outcome: "DENIED",
          source: "ADMIN_UI",
          reason: "resource not found or not PII-bearing",
        });
        throw Object.assign(new Error("Resource not found or is not PII-bearing"), { statusCode: 404 });
      }

      await app.audit.record({
        actorUserId: request.auth!.userId,
        actorRole: request.auth!.roles[0] ?? "UNKNOWN",
        action: "pii.revealed",
        resourceType: params.resourceType,
        resourceId: params.resourceId,
        outcome: "SUCCESS",
        source: "ADMIN_UI",
        reason: input.reason,
      });

      return reply.send(
        jsonSafe({
          ...resource,
          accessLogged: true,
          notice: "This access has been recorded in the append-only audit trail.",
        }),
      );
    },
  );

  /**
   * Privileged download of a document. Object storage is not wired up in this
   * phase, so a short-lived, clearly-labelled simulated URL is returned and the
   * access is audited. The complete document is never streamed by default.
   */
  app.post(
    "/v1/admin/pii/:resourceType/:resourceId/download",
    { preHandler: app.requirePermission("pii:download") },
    async (request, reply) => {
      const params = parseOrThrow(piiParamsSchema, request.params ?? {});
      const input = parseOrThrow(piiAccessSchema, request.body ?? {});
      const resource = await loadPiiResource(app, params.resourceType, params.resourceId);
      if (!resource) throw notFound("Resource not found or is not PII-bearing");

      const { url, expiresAt } = simulatedDownloadUrl(params.resourceType, params.resourceId);
      await app.audit.record({
        actorUserId: request.auth!.userId,
        actorRole: request.auth!.roles[0] ?? "UNKNOWN",
        action: "pii.downloaded",
        resourceType: params.resourceType,
        resourceId: params.resourceId,
        outcome: "SUCCESS",
        source: "ADMIN_UI",
        reason: input.reason,
        metadata: { simulated: true, expiresAt: expiresAt.toISOString() },
      });

      return reply.send(
        jsonSafe({
          resourceType: params.resourceType,
          resourceId: params.resourceId,
          label: resource.label,
          url,
          expiresAt,
          simulated: true,
          accessLogged: true,
          notice: "Simulated download (object storage not configured). This access has been logged.",
        }),
      );
    },
  );

  /** Convenience: the masked view plus its reveal permission expectations. */
  app.get(
    "/v1/admin/pii/:resourceType/:resourceId/masked",
    { preHandler: app.requirePermission("audit:read") },
    async (request, reply) => {
      const params = parseOrThrow(piiParamsSchema, request.params ?? {});
      const resource = await loadPiiResource(app, params.resourceType, params.resourceId);
      if (!resource) throw notFound("Resource not found or is not PII-bearing");
      return reply.send(jsonSafe(toMaskedPiiView(resource)));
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
