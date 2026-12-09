import fp from "fastify-plugin";
import fastifyJwt from "@fastify/jwt";
import type { FastifyReply, FastifyRequest } from "fastify";
import {
  forbidden,
  isOrganisationRole,
  isPlatformRole,
  permissionsForOrgRoles,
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
  /** Organisation roles the user holds *in the active organisation*. */
  orgRoles: Role[];
  /**
   * The organisation the caller is currently acting as, resolved server-side
   * from the session's stored choice (validated against an active membership),
   * the user's default, or the first active membership. `null` for a caller
   * with no active organisation (e.g. a pure individual/provider account).
   */
  activeOrganisationId: string | null;
  /**
   * The effective permission set for a caller acting in their active
   * organisation: platform/self-service roles unioned with the active
   * organisation's organisation roles. Organisation-scoped routes use this.
   */
  permissions: Set<Permission>;
  /**
   * Permissions held through platform (and legacy self-service) roles **only**.
   * The platform administrative surface (`/v1/admin/*`) is gated on this set, so
   * an organisation role can never satisfy a platform route guard — being an
   * organisation owner must not grant platform-admin capability.
   */
  platformPermissions: Set<Permission>;
  /** Every organisation the caller is an active member of (or has a role in). */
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
    const activeMembershipOrgIds = [...new Set(memberships.map((m) => m.organisationId))];
    const organisationIds = [
      ...new Set([
        ...assignments.map((a) => a.organisationId).filter((id): id is string => id !== null),
        ...activeMembershipOrgIds,
      ]),
    ];

    // Resolve the active organisation server-side. The session's stored choice
    // is only honoured while it is still backed by an *active membership*; a
    // client can never force an organisation by sending an id.
    const sessionOrgId = session.activeOrganisationId;
    const activeOrganisationId =
      (sessionOrgId && activeMembershipOrgIds.includes(sessionOrgId) ? sessionOrgId : null) ??
      (user.defaultOrgId && activeMembershipOrgIds.includes(user.defaultOrgId) ? user.defaultOrgId : null) ??
      activeMembershipOrgIds[0] ??
      null;

    // Organisation roles held in the *active* organisation only, so a role in
    // one tenant never grants capability in another.
    const orgRoles = [
      ...new Set(
        assignments
          .filter((a) => a.organisationId !== null && a.organisationId === activeOrganisationId)
          .map((a) => a.role as Role)
          .filter(isOrganisationRole),
      ),
    ];

    // Platform/self-service permissions: everything the caller holds that is
    // *not* scoped to an organisation. This is the set the platform
    // administrative surface is gated on, so an organisation role can never
    // reach a platform route.
    const platformPermissions = permissionsForRoles(roles.filter((r) => !isOrganisationRole(r)));
    // Effective permissions for organisation-scoped routes: the platform set
    // unioned with the active organisation's organisation roles. Users with no
    // organisation roles see exactly the platform set.
    const permissions = new Set<Permission>(platformPermissions);
    for (const permission of permissionsForOrgRoles(orgRoles)) permissions.add(permission);

    const context: AuthContext = {
      userId: user.id,
      sessionId: session.id,
      roles,
      orgRoles,
      activeOrganisationId,
      permissions,
      platformPermissions,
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
      // The platform administrative surface is platform-only. Organisation
      // roles grant capability *within* an organisation and must never satisfy
      // a platform route guard; every other (organisation-scoped) route sees the
      // effective platform ∪ active-organisation set.
      const granted = isPlatformSurface(request.url)
        ? context.platformPermissions
        : context.permissions;
      if (!granted.has(permission)) {
        throw forbidden(`Missing required permission: ${permission}`);
      }
    };
  });
});

/**
 * The platform administrative surface. Every platform-only route lives under
 * this prefix; organisation-scoped routes never do. The permission guard uses
 * it to keep organisation roles out of platform controls.
 */
const PLATFORM_SURFACE_PREFIX = "/v1/admin/";

function isPlatformSurface(url: string): boolean {
  return url.startsWith(PLATFORM_SURFACE_PREFIX);
}
