import type { FastifyInstance, FastifyRequest } from "fastify";
import { forbidden } from "@abuja/shared";
import { jsonSafe } from "../../lib/json.js";
import { parseOrThrow } from "../../lib/http.js";
import {
  archiveOrganisation,
  acceptInvitation,
  changeMemberRole,
  createOrganisation,
  getActiveOrganisation,
  getOrganisation,
  getOrganisationOverview,
  inviteMember,
  listInvitations,
  listMembers,
  listMyOrganisations,
  listOrganisationAuditEvents,
  listOrganisationBookings,
  listOrganisationChangeOrders,
  listOrganisationProjects,
  listOrganisationQuotes,
  listOrganisationSites,
  removeMember,
  resendInvitation,
  revokeInvitation,
  suspendMember,
  switchOrganisation,
  updateOrganisation,
} from "./service.js";
import {
  archiveOrganisationSchema,
  createOrganisationSchema,
  invitationListQuerySchema,
  inviteMemberSchema,
  memberActionSchema,
  memberListQuerySchema,
  memberRoleChangeSchema,
  orgResourceListQuerySchema,
  updateOrganisationSchema,
} from "./schemas.js";

/** The organisation-workspace feature flag is enforced server-side here. */
function orgWorkspacesGuard(app: FastifyInstance) {
  return async function requireOrgWorkspaces(request: FastifyRequest): Promise<void> {
    const ctx = await app.loadAuthContext(request);
    const enabled = await app.flags.isEnabled("org.workspaces", {
      userId: ctx.userId,
      organisationId: ctx.activeOrganisationId,
      organisationIds: ctx.organisationIds,
    });
    if (!enabled) throw forbidden("Organisation workspaces are not enabled in this environment");
  };
}

/**
 * Organisation workspace HTTP surface (multi-user accounts).
 *
 * Every route is authenticated; the service layer enforces the active
 * organisation, membership status and the organisation-scoped permission, so a
 * browser-supplied organisation id can never widen access. Lists are cursor
 * paginated and mutations are audited.
 */
export async function organisationRoutes(app: FastifyInstance) {
  const requireOrgWorkspaces = orgWorkspacesGuard(app);
  // ---- Organisation lifecycle ---------------------------------------------
  app.post("/v1/organisations", { preHandler: [app.requireAuth, requireOrgWorkspaces] }, async (request, reply) => {
    const input = parseOrThrow(createOrganisationSchema, request.body ?? {});
    const org = await createOrganisation(app, request.auth!, input);
    return reply.code(201).send(jsonSafe(org));
  });

  app.get("/v1/organisations", { preHandler: app.requireAuth }, async (request, reply) => {
    return reply.send(jsonSafe(await listMyOrganisations(app, request.auth!)));
  });

  app.get("/v1/organisations/:id", { preHandler: app.requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply.send(jsonSafe(await getOrganisation(app, request.auth!, id)));
  });

  app.patch("/v1/organisations/:id", { preHandler: app.requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = parseOrThrow(updateOrganisationSchema, request.body ?? {});
    return reply.send(jsonSafe(await updateOrganisation(app, request.auth!, id, input)));
  });

  app.post("/v1/organisations/:id/archive", { preHandler: app.requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = parseOrThrow(archiveOrganisationSchema, request.body ?? {});
    return reply.send(jsonSafe(await archiveOrganisation(app, request.auth!, id, input.reason)));
  });

  // ---- Active organisation ------------------------------------------------
  app.get("/v1/me/organisations", { preHandler: app.requireAuth }, async (request, reply) => {
    return reply.send(jsonSafe(await listMyOrganisations(app, request.auth!)));
  });

  app.get("/v1/me/active-organisation", { preHandler: app.requireAuth }, async (request, reply) => {
    return reply.send(jsonSafe(await getActiveOrganisation(app, request.auth!)));
  });

  app.post("/v1/me/organisations/:id/switch", { preHandler: app.requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply.send(jsonSafe(await switchOrganisation(app, request.auth!, id)));
  });

  // ---- Members & invitations ----------------------------------------------
  app.get("/v1/organisations/:id/members", { preHandler: app.requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const query = parseOrThrow(memberListQuerySchema, request.query ?? {});
    return reply.send(jsonSafe(await listMembers(app, request.auth!, id, query)));
  });

  app.post("/v1/organisations/:id/invitations", { preHandler: [app.requireAuth, requireOrgWorkspaces] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = parseOrThrow(inviteMemberSchema, request.body ?? {});
    const result = await inviteMember(app, request.auth!, id, input);
    return reply.code(201).send(jsonSafe(result));
  });

  app.get("/v1/organisations/:id/invitations", { preHandler: app.requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const query = parseOrThrow(invitationListQuerySchema, request.query ?? {});
    return reply.send(jsonSafe(await listInvitations(app, request.auth!, id, query)));
  });

  app.post(
    "/v1/organisations/:id/invitations/:invitationId/resend",
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const { id, invitationId } = request.params as { id: string; invitationId: string };
      return reply.send(jsonSafe(await resendInvitation(app, request.auth!, id, invitationId)));
    },
  );

  app.post(
    "/v1/organisations/:id/invitations/:invitationId/revoke",
    { preHandler: app.requireAuth },
    async (request, reply) => {
      const { id, invitationId } = request.params as { id: string; invitationId: string };
      const input = parseOrThrow(memberActionSchema, request.body ?? {});
      return reply.send(jsonSafe(await revokeInvitation(app, request.auth!, id, invitationId, input.reason)));
    },
  );

  app.post("/v1/invitations/:token/accept", { preHandler: app.requireAuth }, async (request, reply) => {
    const token = (request.params as { token: string }).token;
    return reply.send(jsonSafe(await acceptInvitation(app, request.auth!, token)));
  });

  app.post("/v1/organisations/:id/members/:memberId/role", { preHandler: app.requireAuth }, async (request, reply) => {
    const { id, memberId } = request.params as { id: string; memberId: string };
    const input = parseOrThrow(memberRoleChangeSchema, request.body ?? {});
    return reply.send(jsonSafe(await changeMemberRole(app, request.auth!, id, memberId, input)));
  });

  app.post("/v1/organisations/:id/members/:memberId/suspend", { preHandler: app.requireAuth }, async (request, reply) => {
    const { id, memberId } = request.params as { id: string; memberId: string };
    const input = parseOrThrow(memberActionSchema, request.body ?? {});
    return reply.send(jsonSafe(await suspendMember(app, request.auth!, id, memberId, input)));
  });

  app.post("/v1/organisations/:id/members/:memberId/remove", { preHandler: app.requireAuth }, async (request, reply) => {
    const { id, memberId } = request.params as { id: string; memberId: string };
    const input = parseOrThrow(memberActionSchema, request.body ?? {});
    return reply.send(jsonSafe(await removeMember(app, request.auth!, id, memberId, input)));
  });

  // ---- Workspace resources ------------------------------------------------
  app.get("/v1/organisations/:id/overview", { preHandler: app.requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply.send(jsonSafe(await getOrganisationOverview(app, request.auth!, id)));
  });

  app.get("/v1/organisations/:id/projects", { preHandler: app.requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const query = parseOrThrow(orgResourceListQuerySchema, request.query ?? {});
    return reply.send(jsonSafe(await listOrganisationProjects(app, request.auth!, id, query)));
  });

  app.get("/v1/organisations/:id/sites", { preHandler: app.requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const query = parseOrThrow(orgResourceListQuerySchema, request.query ?? {});
    return reply.send(jsonSafe(await listOrganisationSites(app, request.auth!, id, query)));
  });

  app.get("/v1/organisations/:id/quotes", { preHandler: app.requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const query = parseOrThrow(orgResourceListQuerySchema, request.query ?? {});
    return reply.send(jsonSafe(await listOrganisationQuotes(app, request.auth!, id, query)));
  });

  app.get("/v1/organisations/:id/bookings", { preHandler: app.requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const query = parseOrThrow(orgResourceListQuerySchema, request.query ?? {});
    return reply.send(jsonSafe(await listOrganisationBookings(app, request.auth!, id, query)));
  });

  app.get("/v1/organisations/:id/change-orders", { preHandler: app.requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const query = parseOrThrow(orgResourceListQuerySchema, request.query ?? {});
    return reply.send(jsonSafe(await listOrganisationChangeOrders(app, request.auth!, id, query)));
  });

  app.get("/v1/organisations/:id/audit-events", { preHandler: app.requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const query = parseOrThrow(orgResourceListQuerySchema, request.query ?? {});
    return reply.send(jsonSafe(await listOrganisationAuditEvents(app, request.auth!, id, query)));
  });
}
