import type { FastifyInstance, FastifyRequest } from "fastify";
import { forbidden } from "@abuja/shared";
import { jsonSafe } from "../../lib/json.js";
import { parseOrThrow } from "../../lib/http.js";
import { createFlag, deleteOverride, listFlags, setOverride, updateFlag, type FlagActor } from "./service.js";
import { createFlagSchema, listFlagsQuerySchema, setOverrideSchema, updateFlagSchema } from "./schemas.js";

/**
 * Feature-flag admin surface (Workstream I). Flags gate material changes, so
 * the surface is platform-staff only: a tenant admin must never be able to turn
 * a platform behaviour on or off. Every mutation is audited in the service.
 */
async function platformStaffOnly(request: FastifyRequest) {
  if (!request.auth?.isPlatformStaff) throw forbidden("Platform staff only");
}

function actor(request: FastifyRequest): FlagActor {
  return {
    userId: request.auth!.userId,
    requestId: request.id,
    ip: request.ip,
    userAgent: request.headers["user-agent"],
  };
}

export async function flagRoutes(app: FastifyInstance) {
  app.get(
    "/v1/admin/flags",
    { preHandler: [app.requirePermission("flag:read"), platformStaffOnly] },
    async (request, reply) => {
      const query = parseOrThrow(listFlagsQuerySchema, request.query ?? {});
      return reply.send(jsonSafe({ items: await listFlags(app, query) }));
    },
  );

  app.post(
    "/v1/admin/flags",
    { preHandler: [app.requirePermission("flag:manage"), platformStaffOnly] },
    async (request, reply) => {
      const input = parseOrThrow(createFlagSchema, request.body ?? {});
      return reply.code(201).send(jsonSafe(await createFlag(app, input, actor(request))));
    },
  );

  app.patch(
    "/v1/admin/flags/:key",
    { preHandler: [app.requirePermission("flag:manage"), platformStaffOnly] },
    async (request, reply) => {
      const { key } = request.params as { key: string };
      const patch = parseOrThrow(updateFlagSchema, request.body ?? {});
      return reply.send(jsonSafe(await updateFlag(app, key, patch, actor(request))));
    },
  );

  app.put(
    "/v1/admin/flags/:key/overrides",
    { preHandler: [app.requirePermission("flag:manage"), platformStaffOnly] },
    async (request, reply) => {
      const { key } = request.params as { key: string };
      const input = parseOrThrow(setOverrideSchema, request.body ?? {});
      return reply.send(jsonSafe(await setOverride(app, key, input, actor(request))));
    },
  );

  app.delete(
    "/v1/admin/flags/:key/overrides/:overrideId",
    { preHandler: [app.requirePermission("flag:manage"), platformStaffOnly] },
    async (request, reply) => {
      const { key, overrideId } = request.params as { key: string; overrideId: string };
      return reply.send(jsonSafe(await deleteOverride(app, key, overrideId, actor(request))));
    },
  );
}
