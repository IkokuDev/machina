import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { forbidden } from "@abuja/shared";
import { jsonSafe } from "../../lib/json.js";
import { parseOrThrow } from "../../lib/http.js";
import {
  adminControlsSummary,
  complianceWorkstation,
  configWorkstation,
  exceptionQueue,
  financeWorkstation,
  overview,
} from "./service.js";

const queueQuerySchema = z.object({
  kind: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

const summaryQuerySchema = z.object({
  periodDays: z.coerce.number().int().min(1).max(365).default(7),
});

/**
 * The command centre is an internal tool: platform roles only. Tenant admins
 * (company admins) hold `report:read` for their own dashboards but must never
 * see the cross-tenant exception queue, so every route runs both the permission
 * gate and this platform-staff gate.
 */
async function platformStaffOnly(request: FastifyRequest) {
  if (!request.auth?.isPlatformStaff) throw forbidden("Platform staff only");
}

/**
 * Admin command centre (Workstream D). Read-only, exception-first workstations.
 * Visibility is also permission-scoped inside the service: each exception kind
 * is only returned to a caller who can act on it.
 */
export async function adminRoutes(app: FastifyInstance) {
  app.get(
    "/v1/admin/overview",
    { preHandler: [app.requirePermission("report:read"), platformStaffOnly] },
    async (request, reply) => {
      return reply.send(jsonSafe(await overview(app, request.auth!.permissions)));
    },
  );

  app.get(
    "/v1/admin/exceptions",
    { preHandler: [app.requirePermission("report:read"), platformStaffOnly] },
    async (request, reply) => {
      const query = parseOrThrow(queueQuerySchema, request.query ?? {});
      return reply.send(jsonSafe(await exceptionQueue(app, request.auth!.permissions, query)));
    },
  );

  app.get(
    "/v1/admin/finance",
    { preHandler: [app.requirePermission("payment:read"), platformStaffOnly] },
    async (_request, reply) => {
      return reply.send(jsonSafe(await financeWorkstation(app)));
    },
  );

  app.get(
    "/v1/admin/compliance",
    { preHandler: [app.requirePermission("supplier:verify"), platformStaffOnly] },
    async (_request, reply) => {
      return reply.send(jsonSafe(await complianceWorkstation(app)));
    },
  );

  app.get(
    "/v1/admin/config",
    { preHandler: [app.requirePermission("config:read"), platformStaffOnly] },
    async (_request, reply) => {
      return reply.send(jsonSafe(await configWorkstation(app)));
    },
  );

  /**
   * Admin-controls summary cards. Permission-scoped per card inside the service,
   * so a caller only receives figures they are entitled to act on.
   */
  app.get(
    "/v1/admin/admin-controls",
    { preHandler: [app.requirePermission("report:read"), platformStaffOnly] },
    async (request, reply) => {
      const query = parseOrThrow(summaryQuerySchema, request.query ?? {});
      return reply.send(jsonSafe(await adminControlsSummary(app, request.auth!.permissions, query)));
    },
  );
}
