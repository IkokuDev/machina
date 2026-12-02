import type { FastifyInstance } from "fastify";
import { createHmac, timingSafeEqual } from "node:crypto";
import { badRequest, preconditionFailed } from "@abuja/shared";
import { env } from "../../env.js";
import { jsonSafe } from "../../lib/json.js";
import { parseOrThrow } from "../../lib/http.js";
import { dispatchNotification } from "../../lib/notifications.js";
import { MILESTONE_STEPS, type MilestoneStep } from "../bookings/service.js";
import {
  pdiRequestSchema,
  pdiSubmitSchema,
  pdiWaiveSchema,
  milestoneCompleteSchema,
  dailyCheckInSchema,
  syncCheckInsSchema,
  breakdownSchema,
  resolveBreakdownSchema,
  disputeSchema,
  resolveDisputeSchema,
} from "../bookings/schemas.js";
import {
  acceptPdi,
  completeMilestone,
  getPdiOrderForActor,
  listAssignedPdi,
  openDispute,
  operationsForBooking,
  recordCheckInFromSms,
  recordDailyCheckIn,
  reportBreakdown,
  resolveBreakdown,
  resolveDispute,
  schedulePdi,
  submitPdi,
  syncDailyCheckIns,
  waivePdi,
} from "./service.js";

interface SmsWebhookBody {
  MessageSid?: string;
  SmsSid?: string;
  messageId?: string;
  From?: string;
  from?: string;
  Body?: string;
  body?: string;
}

/** HMAC-SHA256 (hex) over the raw body, compared in constant time. */
function verifySmsSignature(rawBody: string, signature: string | undefined): boolean {
  const secret = env.SMS_WEBHOOK_SECRET;
  if (!secret || !signature) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(signature, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

function looksLikeE164(value: string): boolean {
  return /^\+?\d{7,15}$/.test(value.replace(/[\s-]/g, ""));
}

/**
 * Operations surface (Phase 6). Every route is permission-gated; the ops board
 * reads the aggregate via `GET /v1/bookings/:id/operations`.
 */
export async function operationsRoutes(app: FastifyInstance) {
  app.get(
    "/v1/bookings/:id/operations",
    { preHandler: app.requirePermission("dispatch:read") },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const view = await operationsForBooking(app, id);
      return reply.send(jsonSafe(view));
    },
  );

  // --- PDI ------------------------------------------------------------------
  app.post("/v1/bookings/:id/pdi", { preHandler: app.requirePermission("pdi:assign") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = parseOrThrow(pdiRequestSchema, request.body ?? {});
    const order = await schedulePdi(app, request.auth!, id, input);
    return reply.code(201).send(jsonSafe(order));
  });

  // Technician workspace (pilot hardening, Parts 2 & 3). The list and detail are
  // scoped on the server to the caller's own technician profile(s) — a technician
  // never sees another organisation's inspection — and a signed-in customer may
  // read the inspection for their own booking.
  app.get("/v1/pdi/assigned", { preHandler: app.requirePermission("pdi:read") }, async (request, reply) => {
    const orders = await listAssignedPdi(app, request.auth!);
    return reply.send(jsonSafe({ items: orders }));
  });

  app.get("/v1/pdi/:id", { preHandler: app.requirePermission("pdi:read") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const order = await getPdiOrderForActor(app, request.auth!, id);
    return reply.send(jsonSafe(order));
  });

  // Accept/start the inspection (SCHEDULED → IN_PROGRESS). Idempotent; only the
  // assigned technician (or platform oversight) may call it.
  app.post("/v1/pdi/:id/accept", { preHandler: app.requirePermission("pdi:submit") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const order = await acceptPdi(app, request.auth!, id);
    return reply.send(jsonSafe(order));
  });

  app.post("/v1/pdi/:id/submit", { preHandler: app.requirePermission("pdi:submit") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = parseOrThrow(pdiSubmitSchema, request.body);
    const order = await submitPdi(app, request.auth!, id, input);
    return reply.send(jsonSafe(order));
  });

  // Authorised waiver of a policy-required inspection (brief §4). A PDI-required
  // booking can only reach dispatch with a passed PDI or this recorded override.
  app.post("/v1/bookings/:id/pdi/waive", { preHandler: app.requirePermission("pdi:assign") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = parseOrThrow(pdiWaiveSchema, request.body);
    const order = await waivePdi(app, request.auth!, id, input);
    return reply.send(jsonSafe(order));
  });

  // --- Dispatch milestones --------------------------------------------------
  app.post(
    "/v1/bookings/:id/milestones/:step/complete",
    { preHandler: app.requirePermission("dispatch:update") },
    async (request, reply) => {
      const { id, step } = request.params as { id: string; step: string };
      if (!MILESTONE_STEPS.includes(step as MilestoneStep)) throw badRequest(`Unknown milestone step: ${step}`);
      const input = parseOrThrow(milestoneCompleteSchema, request.body ?? {});
      const milestone = await completeMilestone(app, request.auth!, id, step as MilestoneStep, input);
      return reply.send(jsonSafe(milestone));
    },
  );

  // --- Daily check-ins ------------------------------------------------------
  app.post(
    "/v1/bookings/:id/check-ins",
    { preHandler: app.requirePermission("checkpoint:submit") },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const input = parseOrThrow(dailyCheckInSchema, request.body);
      const checkIn = await recordDailyCheckIn(app, request.auth!, id, input);
      return reply.code(201).send(jsonSafe(checkIn));
    },
  );

  // Offline sync batch: a device replays its whole queue on reconnect and every
  // item is applied at most once (Workstream J).
  app.post(
    "/v1/bookings/:id/check-ins/sync",
    { preHandler: app.requirePermission("checkpoint:submit") },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const input = parseOrThrow(syncCheckInsSchema, request.body ?? {});
      const result = await syncDailyCheckIns(app, request.auth!, id, input.items, {
        sourceChannel: input.sourceChannel,
      });
      return reply.send(jsonSafe(result));
    },
  );

  // Inbound SMS fallback for sites with no data coverage at all. Public but
  // signature-verified, and disabled entirely until a secret is configured.
  app.post(
    "/webhooks/sms",
    { config: { rateLimit: { max: 300, timeWindow: "1 minute" } } },
    async (request, reply) => {
      if (!env.SMS_WEBHOOK_SECRET) {
        throw preconditionFailed("SMS check-in fallback is not configured");
      }
      const rawBody = typeof request.rawBody === "string" ? request.rawBody : "";
      const signature = request.headers["x-sms-signature"];
      if (!verifySmsSignature(rawBody, typeof signature === "string" ? signature : undefined)) {
        app.metrics.webhookEvents.inc({ provider: "sms", event: "check_in", result: "signature_rejected" });
        throw badRequest("Invalid SMS webhook signature");
      }

      const body = (request.body ?? {}) as SmsWebhookBody;
      const messageId = body.MessageSid ?? body.SmsSid ?? body.messageId;
      const from = body.From ?? body.from ?? "";
      const text = body.Body ?? body.body ?? "";
      if (!messageId) throw badRequest("SMS webhook is missing a message id");
      if (!text.trim()) throw badRequest("SMS webhook is missing a body");

      const outcome = await recordCheckInFromSms(app, { messageId, from: from || "unknown", body: text });

      const replyBody = outcome.ok
        ? outcome.duplicate
          ? `Already logged for ${outcome.bookingReference}.`
          : `Check-in logged for ${outcome.bookingReference}.`
        : `Could not log check-in: ${outcome.reason}`;
      if (looksLikeE164(from)) {
        await dispatchNotification(app, {
          channel: "SMS",
          to: from,
          body: replyBody,
          templateKey: "check_in.sms_reply",
          relatedType: outcome.bookingId ? "Booking" : undefined,
          relatedId: outcome.bookingId,
        });
      }
      app.metrics.webhookEvents.inc({
        provider: "sms",
        event: "check_in",
        result: outcome.ok ? (outcome.duplicate ? "duplicate" : "queued") : "rejected",
      });
      return reply.send(jsonSafe({ ...outcome, reply: replyBody }));
    },
  );

  // --- Breakdowns -----------------------------------------------------------
  app.post(
    "/v1/bookings/:id/breakdowns",
    { preHandler: app.requirePermission("checkpoint:submit") },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const input = parseOrThrow(breakdownSchema, request.body);
      const incident = await reportBreakdown(app, request.auth!, id, input);
      return reply.code(201).send(jsonSafe(incident));
    },
  );

  app.post(
    "/v1/breakdowns/:id/resolve",
    { preHandler: app.requirePermission("dispatch:update") },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const input = parseOrThrow(resolveBreakdownSchema, request.body);
      const incident = await resolveBreakdown(app, request.auth!, id, input);
      return reply.send(jsonSafe(incident));
    },
  );

  // --- Disputes -------------------------------------------------------------
  app.post("/v1/bookings/:id/disputes", { preHandler: app.requirePermission("dispute:open") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = parseOrThrow(disputeSchema, request.body);
    const dispute = await openDispute(app, request.auth!, id, input);
    return reply.code(201).send(jsonSafe(dispute));
  });

  app.post("/v1/disputes/:id/resolve", { preHandler: app.requirePermission("dispute:manage") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = parseOrThrow(resolveDisputeSchema, request.body);
    const dispute = await resolveDispute(app, request.auth!, id, input);
    return reply.send(jsonSafe(dispute));
  });
}
