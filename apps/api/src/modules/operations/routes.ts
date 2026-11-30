import type { FastifyInstance } from "fastify";
import { badRequest } from "@abuja/shared";
import { jsonSafe } from "../../lib/json.js";
import { parseOrThrow } from "../../lib/http.js";
import { MILESTONE_STEPS, type MilestoneStep } from "../bookings/service.js";
import {
  pdiRequestSchema,
  pdiSubmitSchema,
  milestoneCompleteSchema,
  dailyCheckInSchema,
  breakdownSchema,
  resolveBreakdownSchema,
  disputeSchema,
  resolveDisputeSchema,
} from "../bookings/schemas.js";
import {
  completeMilestone,
  openDispute,
  operationsForBooking,
  recordDailyCheckIn,
  reportBreakdown,
  resolveBreakdown,
  resolveDispute,
  schedulePdi,
  submitPdi,
} from "./service.js";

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

  app.post("/v1/pdi/:id/submit", { preHandler: app.requirePermission("pdi:submit") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = parseOrThrow(pdiSubmitSchema, request.body);
    const order = await submitPdi(app, request.auth!, id, input);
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
