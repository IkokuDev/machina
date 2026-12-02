import type { FastifyInstance, FastifyRequest } from "fastify";
import { forbidden } from "@abuja/shared";
import { jsonSafe } from "../../lib/json.js";
import { parseOrThrow } from "../../lib/http.js";
import {
  listDebriefs,
  listInterventions,
  pilotDigest,
  pilotOverview,
  pilotScorecard,
  recordDebrief,
  recordIntervention,
  updatePilotConfig,
  type PilotActor,
} from "./service.js";
import {
  recordDebriefSchema,
  recordInterventionSchema,
  updatePilotConfigSchema,
} from "./schemas.js";

/**
 * Controlled-pilot surface (Workstream K). Platform-staff only: the pilot
 * controls steer platform-wide behaviour (concurrency cap, supplier approval,
 * forced PDI), so a tenant admin must never be able to arm or disarm them. Every
 * mutation is audited in the service.
 */
async function platformStaffOnly(request: FastifyRequest) {
  if (!request.auth?.isPlatformStaff) throw forbidden("Platform staff only");
}

function actor(request: FastifyRequest): PilotActor {
  return {
    userId: request.auth!.userId,
    requestId: request.id,
    ip: request.ip,
    userAgent: request.headers["user-agent"],
  };
}

export async function pilotRoutes(app: FastifyInstance) {
  app.get(
    "/v1/admin/pilot",
    { preHandler: [app.requirePermission("pilot:read"), platformStaffOnly] },
    async (_request, reply) => {
      return reply.send(jsonSafe(await pilotOverview(app)));
    },
  );

  app.get(
    "/v1/admin/pilot/scorecard",
    { preHandler: [app.requirePermission("pilot:read"), platformStaffOnly] },
    async (_request, reply) => {
      return reply.send(jsonSafe(await pilotScorecard(app)));
    },
  );

  // The same digest the daily job produces, available on demand for drill-down
  // (defaults to the last 24 hours; `days` or an explicit `from`/`to` overrides).
  app.get(
    "/v1/admin/pilot/digest",
    { preHandler: [app.requirePermission("pilot:read"), platformStaffOnly] },
    async (request, reply) => {
      const query = (request.query ?? {}) as { from?: string; to?: string; days?: string };
      const to = query.to ? new Date(query.to) : new Date();
      const from = query.from ? new Date(query.from) : new Date(to.getTime() - (query.days ? Number(query.days) : 1) * 86_400_000);
      return reply.send(jsonSafe(await pilotDigest(app, { from, to })));
    },
  );

  app.patch(
    "/v1/admin/pilot/config",
    { preHandler: [app.requirePermission("pilot:manage"), platformStaffOnly] },
    async (request, reply) => {
      const input = parseOrThrow(updatePilotConfigSchema, request.body ?? {});
      return reply.send(jsonSafe(await updatePilotConfig(app, input, actor(request))));
    },
  );

  app.get(
    "/v1/admin/pilot/interventions",
    { preHandler: [app.requirePermission("pilot:read"), platformStaffOnly] },
    async (request, reply) => {
      const query = (request.query ?? {}) as { bookingId?: string; kind?: string; limit?: string };
      const items = await listInterventions(app, {
        bookingId: query.bookingId,
        kind: query.kind,
        limit: query.limit ? Number(query.limit) : undefined,
      });
      return reply.send(jsonSafe({ items }));
    },
  );

  app.post(
    "/v1/admin/pilot/interventions",
    { preHandler: [app.requirePermission("pilot:manage"), platformStaffOnly] },
    async (request, reply) => {
      const input = parseOrThrow(recordInterventionSchema, request.body ?? {});
      return reply.code(201).send(jsonSafe(await recordIntervention(app, input, actor(request))));
    },
  );

  app.get(
    "/v1/admin/pilot/debriefs",
    { preHandler: [app.requirePermission("pilot:read"), platformStaffOnly] },
    async (request, reply) => {
      const query = (request.query ?? {}) as { bookingId?: string; limit?: string };
      const items = await listDebriefs(app, {
        bookingId: query.bookingId,
        limit: query.limit ? Number(query.limit) : undefined,
      });
      return reply.send(jsonSafe({ items }));
    },
  );

  app.post(
    "/v1/admin/pilot/debriefs",
    { preHandler: [app.requirePermission("pilot:manage"), platformStaffOnly] },
    async (request, reply) => {
      const input = parseOrThrow(recordDebriefSchema, request.body ?? {});
      return reply.code(201).send(jsonSafe(await recordDebrief(app, input, actor(request))));
    },
  );
}
