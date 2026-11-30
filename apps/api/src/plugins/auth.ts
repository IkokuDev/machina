import fp from "fastify-plugin";
import fastifyJwt from "@fastify/jwt";
import type { FastifyReply, FastifyRequest } from "fastify";
import {
  forbidden,
  isPlatformRole,
  permissionsForRoles,
  unauthorized,
  type Permission,
  type Role,
} from "@abuja/shared";
import { env } from "../env.js";

export interface AccessTokenPayload {
  sub: string;
  sid: string;
}

export interface AuthContext {
  userId: string;
  sessionId: string;
  roles: Role[];
  permissions: Set<Permission>;
  organisationIds: string[];
  isPlatformStaff: boolean;
}

declare module "fastify" {
  interface FastifyRequest {
    auth: AuthContext | null;
  }
  interface FastifyInstance {
    requireAuth: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    requirePermission: (
      permission: Permission,
    ) => (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    /** Load and cache the auth context for the current request. */
    loadAuthContext: (request: FastifyRequest) => Promise<AuthContext>;
  }
}

export const authPlugin = fp(async (app) => {
  await app.register(fastifyJwt, {
    secret: env.JWT_SECRET,
    sign: { expiresIn: env.JWT_EXPIRES_IN },
  });

  app.decorateRequest("auth", null);

  async function loadAuthContext(request: FastifyRequest): Promise<AuthContext> {
    if (request.auth) return request.auth;

    const payload = await request.jwtVerify<AccessTokenPayload>();

    const session = await app.prisma.authSession.findUnique({ where: { id: payload.sid } });
    if (
      !session ||
      session.revokedAt !== null ||
      session.expiresAt.getTime() < Date.now() ||
      session.userId !== payload.sub
    ) {
      throw unauthorized("Session expired or revoked");
    }

    const user = await app.prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user || user.status !== "ACTIVE") throw unauthorized("Account is not active");

    const assignments = await app.prisma.roleAssignment.findMany({ where: { userId: user.id } });
    const memberships = await app.prisma.orgMembership.findMany({
      where: { userId: user.id, status: "ACTIVE" },
    });

    const roles = [...new Set(assignments.map((a) => a.role as Role))];
    const organisationIds = [
      ...new Set([
        ...assignments.map((a) => a.organisationId).filter((id): id is string => id !== null),
        ...memberships.map((m) => m.organisationId),
      ]),
    ];

    const context: AuthContext = {
      userId: user.id,
      sessionId: session.id,
      roles,
      permissions: permissionsForRoles(roles),
      organisationIds,
      isPlatformStaff: roles.some(isPlatformRole),
    };
    request.auth = context;

    // Best-effort session freshness marker (throttled to once a minute).
    const lastUsed = session.lastUsedAt?.getTime() ?? 0;
    if (Date.now() - lastUsed > 60_000) {
      void app.prisma.authSession
        .update({ where: { id: session.id }, data: { lastUsedAt: new Date() } })
        .catch(() => undefined);
    }

    return context;
  }

  app.decorate("loadAuthContext", loadAuthContext);

  app.decorate("requireAuth", async (request: FastifyRequest) => {
    await loadAuthContext(request);
  });

  app.decorate("requirePermission", (permission: Permission) => {
    return async (request: FastifyRequest) => {
      const context = await loadAuthContext(request);
      if (!context.permissions.has(permission)) {
        throw forbidden(`Missing required permission: ${permission}`);
      }
    };
  });
});
