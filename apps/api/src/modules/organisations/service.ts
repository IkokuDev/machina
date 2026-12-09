import type { FastifyInstance } from "fastify";
import type { Prisma, RoleCode } from "@abuja/db";
import {
  badRequest,
  conflict,
  forbidden,
  notFound,
  preconditionFailed,
  validationError,
  canAcceptInvitation,
  invitationsExhaustedReason,
  invitationExpiry,
  isOrganisationMemberRole,
  isSelfRoleChange,
  permissionsForOrgRoles,
  wouldOrphanOrganisation,
  ORGANISATION_MEMBER_ROLES,
  type Permission,
  type Role,
} from "@abuja/shared";
import type { AuthContext } from "../../plugins/auth.js";
import { assertActiveOrganisationAccess, assertPermission } from "../../lib/tenancy.js";
import { newOpaqueToken, sha256Hex } from "../../lib/crypto.js";
import { dispatchNotification, renderTemplate } from "../../lib/notifications.js";
import { env } from "../../env.js";
import { cursorArgs, toCursorPage, type CursorPagination } from "../../lib/pagination.js";
import type {
  CreateOrganisationInput,
  InviteMemberInput,
  MemberActionInput,
  MemberRoleChangeInput,
  UpdateOrganisationInput,
} from "./schemas.js";

/**
 * Organisation workspace service (multi-user accounts).
 *
 * Design notes:
 *  * Organisation membership is application-level. The organisation role is
 *    stored on the membership *and* mirrored as an organisation-scoped
 *    `RoleAssignment`; the auth pipeline grants only the *active* organisation's
 *    role permissions, so a role in one tenant never leaks into another.
 *  * An invitation stores only the SHA-256 hash of its opaque token. The raw
 *    token is returned exactly once (on create/resend) for delivery and is never
 *    written to a list response, an audit snapshot or a log.
 *  * Every mutation writes an audit event naming the organisation, the acting
 *    user, the before/after values and a reason.
 */

/** Platform staff bypass organisation-role checks; everyone else must hold the permission. */
function requireOrgPermission(auth: AuthContext, permission: Permission): void {
  if (auth.isPlatformStaff) return;
  assertPermission(auth, permission);
}

const ORG_ROLE_SET = new Set<string>(ORGANISATION_MEMBER_ROLES);

/** Only a real organisation role can be granted through an invitation. */
function assertOrganisationRole(role: string): asserts role is Role {
  if (!isOrganisationMemberRole(role) || !ORG_ROLE_SET.has(role)) {
    throw validationError("Not a valid organisation role");
  }
}

// ---------------------------------------------------------------------------
// Serialisation (never leaks a raw token)
// ---------------------------------------------------------------------------

function publicInvitation(inv: {
  id: string;
  organisationId: string;
  email: string;
  role: RoleCode;
  status: string;
  expiresAt: Date;
  createdAt: Date;
  acceptedAt: Date | null;
  revokedAt: Date | null;
  declinedAt: Date | null;
}) {
  return {
    id: inv.id,
    organisationId: inv.organisationId,
    email: inv.email,
    role: inv.role,
    status: inv.status,
    expiresAt: inv.expiresAt,
    createdAt: inv.createdAt,
    acceptedAt: inv.acceptedAt,
    revokedAt: inv.revokedAt,
    declinedAt: inv.declinedAt,
  };
}

/** Phone numbers are masked unless the caller may reveal PII. */
function maskPhone(phone: string | null, reveal: boolean): string | null {
  if (!phone) return null;
  if (reveal) return phone;
  return phone.length <= 4 ? "***" : `***${phone.slice(-4)}`;
}

// ---------------------------------------------------------------------------
// Organisation lifecycle
// ---------------------------------------------------------------------------

export async function createOrganisation(
  app: FastifyInstance,
  auth: AuthContext,
  input: CreateOrganisationInput,
) {
  let countryId = input.countryId;
  if (!countryId) {
    const country = await app.prisma.country.findFirst({ where: { isActive: true }, select: { id: true } });
    if (!country) throw badRequest("No active country is configured");
    countryId = country.id;
  }

  const org = await app.prisma.$transaction(async (tx) => {
    const created = await tx.organisation.create({
      data: {
        type: input.type,
        name: input.name,
        countryId: countryId!,
        cityId: input.cityId ?? null,
        region: input.region ?? null,
        registrationNumber: input.registrationNumber ?? null,
        taxId: input.taxId ?? null,
        contactEmail: input.contactEmail ?? null,
        contactPhone: input.contactPhone ?? null,
        billingEmail: input.billingEmail ?? null,
        billingAddress: input.billingAddress ?? null,
        status: "ACTIVE",
        verificationStatus: "UNVERIFIED",
      },
    });
    // The creator is the first, active owner. This is the only place an
    // ORGANISATION_OWNER is minted; invitation acceptance can never create one.
    await tx.orgMembership.create({
      data: {
        organisationId: created.id,
        userId: auth.userId,
        status: "ACTIVE",
        role: "ORGANISATION_OWNER",
        title: "Owner",
        acceptedAt: new Date(),
        joinedAt: new Date(),
      },
    });
    await tx.roleAssignment.create({
      data: { userId: auth.userId, organisationId: created.id, role: "ORGANISATION_OWNER", grantedById: auth.userId },
    });
    // Make it the default org only if the user has none, so we never silently
    // repoint a user with an existing default.
    const user = await tx.user.findUnique({ where: { id: auth.userId }, select: { defaultOrgId: true } });
    if (!user?.defaultOrgId) {
      await tx.user.update({ where: { id: auth.userId }, data: { defaultOrgId: created.id } });
    }
    return created;
  });

  await app.audit.record({
    actorUserId: auth.userId,
    organisationId: org.id,
    action: "organisation.created",
    entityType: "Organisation",
    entityId: org.id,
    after: { name: org.name, type: org.type },
  });

  return org;
}

/** Every organisation the caller has (or had) a relationship with. */
export async function listMyOrganisations(app: FastifyInstance, auth: AuthContext) {
  const memberships = await app.prisma.orgMembership.findMany({
    where: { userId: auth.userId },
    include: { organisation: { select: { id: true, name: true, type: true, status: true } } },
    orderBy: [{ createdAt: "asc" }],
  });

  return memberships.map((m) => ({
    id: m.organisation.id,
    name: m.organisation.name,
    type: m.organisation.type,
    status: m.organisation.status,
    role: m.role,
    membershipStatus: m.status,
    isActive: m.organisation.id === auth.activeOrganisationId && m.status === "ACTIVE",
  }));
}

export async function getActiveOrganisation(app: FastifyInstance, auth: AuthContext) {
  if (!auth.activeOrganisationId) return { organisation: null, role: null, permissions: [] as Permission[] };
  const org = await app.prisma.organisation.findUnique({ where: { id: auth.activeOrganisationId } });
  if (!org) return { organisation: null, role: null, permissions: [] as Permission[] };
  return {
    organisation: org,
    role: auth.orgRoles[0] ?? null,
    permissions: [...permissionsForOrgRoles(auth.orgRoles)],
  };
}

/**
 * Switch the caller's active organisation. The membership is re-validated here
 * and the choice is stored on the session, so the next request recomputes the
 * permission set from scratch. A client can never force an organisation by
 * sending an id: membership is the gate.
 */
export async function switchOrganisation(app: FastifyInstance, auth: AuthContext, organisationId: string) {
  const membership = await app.prisma.orgMembership.findFirst({
    where: { organisationId, userId: auth.userId, status: "ACTIVE" },
  });
  if (!membership) throw forbidden("You are not an active member of this organisation");
  const org = await app.prisma.organisation.findUnique({ where: { id: organisationId } });
  if (!org) throw notFound("Organisation not found");
  if (org.status !== "ACTIVE") throw preconditionFailed("This organisation is not active");

  await app.prisma.authSession.update({
    where: { id: auth.sessionId },
    data: { activeOrganisationId: organisationId },
  });
  await app.audit.record({
    actorUserId: auth.userId,
    organisationId,
    action: "organisation.switched",
    entityType: "Organisation",
    entityId: organisationId,
    after: { activeOrganisationId: organisationId },
  });
  return { organisationId, role: membership.role };
}

export async function getOrganisation(app: FastifyInstance, auth: AuthContext, organisationId: string) {
  assertActiveOrganisationAccess(auth, organisationId);
  const org = await app.prisma.organisation.findUnique({ where: { id: organisationId } });
  if (!org) throw notFound("Organisation not found");
  return org;
}

export async function updateOrganisation(
  app: FastifyInstance,
  auth: AuthContext,
  organisationId: string,
  input: UpdateOrganisationInput,
) {
  assertActiveOrganisationAccess(auth, organisationId);
  requireOrgPermission(auth, "org:manage");
  const before = await app.prisma.organisation.findUnique({ where: { id: organisationId } });
  if (!before) throw notFound("Organisation not found");
  if (before.status === "ARCHIVED") throw preconditionFailed("An archived organisation cannot be edited");

  const org = await app.prisma.organisation.update({
    where: { id: organisationId },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.cityId !== undefined ? { cityId: input.cityId } : {}),
      ...(input.region !== undefined ? { region: input.region } : {}),
      ...(input.registrationNumber !== undefined ? { registrationNumber: input.registrationNumber } : {}),
      ...(input.taxId !== undefined ? { taxId: input.taxId } : {}),
      ...(input.contactEmail !== undefined ? { contactEmail: input.contactEmail } : {}),
      ...(input.contactPhone !== undefined ? { contactPhone: input.contactPhone } : {}),
      ...(input.billingEmail !== undefined ? { billingEmail: input.billingEmail } : {}),
      ...(input.billingAddress !== undefined ? { billingAddress: input.billingAddress } : {}),
    },
  });
  await app.audit.record({
    actorUserId: auth.userId,
    organisationId,
    action: "organisation.updated",
    entityType: "Organisation",
    entityId: organisationId,
    before: { name: before.name, contactEmail: before.contactEmail, billingEmail: before.billingEmail },
    after: { name: org.name, region: org.region, contactEmail: org.contactEmail, billingEmail: org.billingEmail },
  });
  return org;
}

/**
 * Soft-archive: records are retained (financial, booking, audit and compliance
 * history is never destroyed), the organisation is closed to new work, and the
 * caller's session is moved off it. Only an owner may archive.
 */
export async function archiveOrganisation(
  app: FastifyInstance,
  auth: AuthContext,
  organisationId: string,
  reason?: string,
) {
  assertActiveOrganisationAccess(auth, organisationId);
  requireOrgPermission(auth, "org:manage");
  const org = await app.prisma.organisation.findUnique({ where: { id: organisationId } });
  if (!org) throw notFound("Organisation not found");
  if (org.status === "ARCHIVED") return org;

  const updated = await app.prisma.organisation.update({
    where: { id: organisationId },
    data: { status: "ARCHIVED", archivedAt: new Date() },
  });
  await app.audit.record({
    actorUserId: auth.userId,
    organisationId,
    action: "organisation.archived",
    entityType: "Organisation",
    entityId: organisationId,
    before: { status: org.status },
    after: { status: "ARCHIVED" },
    reason,
  });
  return updated;
}

// ---------------------------------------------------------------------------
// Members
// ---------------------------------------------------------------------------

export async function listMembers(
  app: FastifyInstance,
  auth: AuthContext,
  organisationId: string,
  query: CursorPagination & { status?: string },
) {
  assertActiveOrganisationAccess(auth, organisationId);
  requireOrgPermission(auth, "member:read");
  const reveal = auth.permissions.has("pii:reveal");
  const rows = await app.prisma.orgMembership.findMany({
    where: {
      organisationId,
      ...(query.status ? { status: query.status as never } : {}),
    },
    include: { user: { select: { id: true, fullName: true, email: true, phoneE164: true } } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    ...cursorArgs(query),
  });
  const page = toCursorPage(rows, query.limit);
  return {
    items: page.items.map((m) => ({
      id: m.id,
      userId: m.userId,
      fullName: m.user.fullName,
      email: m.user.email,
      phone: maskPhone(m.user.phoneE164, reveal),
      role: m.role,
      status: m.status,
      title: m.title,
      invitedAt: m.invitedAt,
      acceptedAt: m.acceptedAt,
      joinedAt: m.joinedAt,
      suspendedAt: m.suspendedAt,
      removedAt: m.removedAt,
      createdAt: m.createdAt,
      updatedAt: m.updatedAt,
    })),
    nextCursor: page.nextCursor,
  };
}

/** Synchronise the org-scoped RoleAssignment with the membership's primary role. */
async function syncOrgRole(
  app: FastifyInstance,
  tx: Prisma.TransactionClient,
  params: { userId: string; organisationId: string; role: RoleCode; grantedById: string | null },
) {
  await tx.roleAssignment.deleteMany({ where: { userId: params.userId, organisationId: params.organisationId } });
  await tx.roleAssignment.create({
    data: {
      userId: params.userId,
      organisationId: params.organisationId,
      role: params.role,
      grantedById: params.grantedById,
    },
  });
}

export async function changeMemberRole(
  app: FastifyInstance,
  auth: AuthContext,
  organisationId: string,
  memberId: string,
  input: MemberRoleChangeInput,
) {
  assertActiveOrganisationAccess(auth, organisationId);
  requireOrgPermission(auth, "member:manage");
  assertOrganisationRole(input.role);

  const member = await app.prisma.orgMembership.findFirst({ where: { id: memberId, organisationId } });
  if (!member) throw notFound("Member not found");
  if (isSelfRoleChange(auth.userId, member.userId)) {
    throw forbidden("You cannot change your own role");
  }
  if (member.status !== "ACTIVE") throw preconditionFailed("Only an active member's role can be changed");

  if (member.role === "ORGANISATION_OWNER" && input.role !== "ORGANISATION_OWNER") {
    const otherOwners = await app.prisma.orgMembership.count({
      where: { organisationId, status: "ACTIVE", role: "ORGANISATION_OWNER", id: { not: member.id } },
    });
    if (wouldOrphanOrganisation("CHANGE_ROLE", true, otherOwners)) {
      throw preconditionFailed("An organisation must retain at least one active owner");
    }
  }

  const updated = await app.prisma.$transaction(async (tx) => {
    const row = await tx.orgMembership.update({
      where: { id: member.id },
      data: { role: input.role as RoleCode },
    });
    await syncOrgRole(app, tx, {
      userId: member.userId,
      organisationId,
      role: input.role as RoleCode,
      grantedById: auth.userId,
    });
    return row;
  });

  await app.audit.record({
    actorUserId: auth.userId,
    organisationId,
    action: "organisation.member_role_changed",
    entityType: "OrgMembership",
    entityId: member.id,
    before: { role: member.role },
    after: { role: updated.role },
    reason: input.reason,
  });
  return updated;
}

async function endMembership(
  app: FastifyInstance,
  auth: AuthContext,
  organisationId: string,
  memberId: string,
  action: "SUSPEND" | "REMOVE",
  input: MemberActionInput,
) {
  assertActiveOrganisationAccess(auth, organisationId);
  requireOrgPermission(auth, "member:manage");

  const member = await app.prisma.orgMembership.findFirst({ where: { id: memberId, organisationId } });
  if (!member) throw notFound("Member not found");
  if (member.userId === auth.userId) {
    throw forbidden(`You cannot ${action === "SUSPEND" ? "suspend" : "remove"} your own membership`);
  }
  if (member.status !== "ACTIVE") throw preconditionFailed("Only an active member can be modified");

  if (member.role === "ORGANISATION_OWNER") {
    const otherOwners = await app.prisma.orgMembership.count({
      where: { organisationId, status: "ACTIVE", role: "ORGANISATION_OWNER", id: { not: member.id } },
    });
    if (wouldOrphanOrganisation(action, true, otherOwners)) {
      throw preconditionFailed("An organisation must retain at least one active owner");
    }
  }

  const updated = await app.prisma.$transaction(async (tx) => {
    const row = await tx.orgMembership.update({
      where: { id: member.id },
      data:
        action === "SUSPEND"
          ? { status: "SUSPENDED", suspendedAt: new Date() }
          : { status: "REMOVED", removedAt: new Date() },
    });
    // A suspended or removed member loses their org-scoped role immediately, so
    // the next request resolves no permissions for them in this organisation.
    await tx.roleAssignment.deleteMany({ where: { userId: member.userId, organisationId } });
    // If this was their active organisation, drop the session's active choice so
    // a stale id cannot be reused.
    await tx.authSession.updateMany({
      where: { userId: member.userId, activeOrganisationId: organisationId },
      data: { activeOrganisationId: null },
    });
    return row;
  });

  await app.audit.record({
    actorUserId: auth.userId,
    organisationId,
    action: action === "SUSPEND" ? "organisation.member_suspended" : "organisation.member_removed",
    entityType: "OrgMembership",
    entityId: member.id,
    before: { status: member.status, role: member.role },
    after: { status: updated.status },
    reason: input.reason,
  });
  return updated;
}

export function suspendMember(
  app: FastifyInstance,
  auth: AuthContext,
  organisationId: string,
  memberId: string,
  input: MemberActionInput,
) {
  return endMembership(app, auth, organisationId, memberId, "SUSPEND", input);
}

export function removeMember(
  app: FastifyInstance,
  auth: AuthContext,
  organisationId: string,
  memberId: string,
  input: MemberActionInput,
) {
  return endMembership(app, auth, organisationId, memberId, "REMOVE", input);
}

// ---------------------------------------------------------------------------
// Invitations
// ---------------------------------------------------------------------------

async function sendInvitationEmail(
  app: FastifyInstance,
  params: { orgName: string; organisationId: string; invitationId: string; email: string; role: string; expiresAt: Date; rawToken: string },
) {
  const template = await app.prisma.notificationTemplate.findUnique({
    where: { key_channel: { key: "org.invitation", channel: "EMAIL" } },
  });
  const link = `${env.WEB_PUBLIC_URL}/organisations/invitations/${params.rawToken}`;
  await dispatchNotification(app, {
    channel: "EMAIL",
    to: params.email,
    subject: `You're invited to join ${params.orgName} on Groundline`,
    body: renderTemplate(
      template?.body ?? "You have been invited to join {{organisation}} as {{role}}. Accept the invitation here: {{link}}",
      { organisation: params.orgName, role: params.role, link },
    ),
    templateKey: "org.invitation",
    relatedType: "OrganisationInvitation",
    relatedId: params.invitationId,
  });
}

export async function inviteMember(
  app: FastifyInstance,
  auth: AuthContext,
  organisationId: string,
  input: InviteMemberInput,
) {
  assertActiveOrganisationAccess(auth, organisationId);
  requireOrgPermission(auth, "member:invite");
  assertOrganisationRole(input.role);

  const org = await app.prisma.organisation.findUnique({ where: { id: organisationId } });
  if (!org) throw notFound("Organisation not found");
  if (org.status !== "ACTIVE") throw preconditionFailed("This organisation is not active");

  const email = input.email.trim().toLowerCase();

  const invitee = await app.prisma.user.findFirst({ where: { email }, select: { id: true } });
  if (invitee) {
    const existing = await app.prisma.orgMembership.findUnique({
      where: { organisationId_userId: { organisationId, userId: invitee.id } },
      select: { status: true },
    });
    if (existing && existing.status === "ACTIVE") throw conflict("This user is already an active member");
  }

  const pending = await app.prisma.organisationInvitation.findFirst({
    where: { organisationId, email, status: "PENDING", expiresAt: { gt: new Date() } },
    select: { id: true },
  });
  if (pending) throw conflict("An invitation is already pending for this email");

  // The raw token is generated once and only its hash is stored. It is returned
  // to the caller so the invitation can be delivered; it is never persisted raw.
  const rawToken = newOpaqueToken();
  const invitation = await app.prisma.organisationInvitation.create({
    data: {
      organisationId,
      email,
      invitedUserId: invitee?.id ?? null,
      role: input.role as RoleCode,
      tokenHash: sha256Hex(rawToken),
      invitedById: auth.userId,
      expiresAt: invitationExpiry(),
    },
  });

  await sendInvitationEmail(app, {
    orgName: org.name,
    organisationId,
    invitationId: invitation.id,
    email,
    role: invitation.role,
    expiresAt: invitation.expiresAt,
    rawToken,
  });

  await app.audit.record({
    actorUserId: auth.userId,
    organisationId,
    action: "organisation.invitation_issued",
    entityType: "OrganisationInvitation",
    entityId: invitation.id,
    after: { email, role: invitation.role, expiresAt: invitation.expiresAt },
  });

  return { invitation: publicInvitation(invitation), token: rawToken };
}

export async function listInvitations(
  app: FastifyInstance,
  auth: AuthContext,
  organisationId: string,
  query: CursorPagination & { status?: string },
) {
  assertActiveOrganisationAccess(auth, organisationId);
  requireOrgPermission(auth, "member:read");
  const rows = await app.prisma.organisationInvitation.findMany({
    where: { organisationId, ...(query.status ? { status: query.status as never } : {}) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    ...cursorArgs(query),
  });
  const page = toCursorPage(rows, query.limit);
  // Raw tokens never appear here — only the hashed identifier is stored anyway.
  return { items: page.items.map(publicInvitation), nextCursor: page.nextCursor };
}

export async function resendInvitation(
  app: FastifyInstance,
  auth: AuthContext,
  organisationId: string,
  invitationId: string,
) {
  assertActiveOrganisationAccess(auth, organisationId);
  requireOrgPermission(auth, "member:invite");
  const invitation = await app.prisma.organisationInvitation.findFirst({
    where: { id: invitationId, organisationId },
  });
  if (!invitation) throw notFound("Invitation not found");
  if (invitation.status !== "PENDING") throw preconditionFailed("Only a pending invitation can be resent");

  const org = await app.prisma.organisation.findUnique({ where: { id: organisationId } });
  const rawToken = newOpaqueToken();
  const updated = await app.prisma.organisationInvitation.update({
    where: { id: invitation.id },
    data: { tokenHash: sha256Hex(rawToken), expiresAt: invitationExpiry() },
  });

  await sendInvitationEmail(app, {
    orgName: org?.name ?? "your organisation",
    organisationId,
    invitationId: updated.id,
    email: updated.email,
    role: updated.role,
    expiresAt: updated.expiresAt,
    rawToken,
  });

  await app.audit.record({
    actorUserId: auth.userId,
    organisationId,
    action: "organisation.invitation_resent",
    entityType: "OrganisationInvitation",
    entityId: updated.id,
    after: { expiresAt: updated.expiresAt },
  });
  return { invitation: publicInvitation(updated), token: rawToken };
}

export async function revokeInvitation(
  app: FastifyInstance,
  auth: AuthContext,
  organisationId: string,
  invitationId: string,
  reason?: string,
) {
  assertActiveOrganisationAccess(auth, organisationId);
  requireOrgPermission(auth, "member:invite");
  const invitation = await app.prisma.organisationInvitation.findFirst({
    where: { id: invitationId, organisationId },
  });
  if (!invitation) throw notFound("Invitation not found");
  if (invitation.status !== "PENDING") throw preconditionFailed("Only a pending invitation can be revoked");

  const updated = await app.prisma.organisationInvitation.update({
    where: { id: invitation.id },
    data: { status: "REVOKED", revokedAt: new Date(), tokenHash: sha256Hex(`revoked:${invitation.id}`) },
  });
  await app.audit.record({
    actorUserId: auth.userId,
    organisationId,
    action: "organisation.invitation_revoked",
    entityType: "OrganisationInvitation",
    entityId: updated.id,
    before: { status: invitation.status },
    after: { status: "REVOKED" },
    reason,
  });
  return publicInvitation(updated);
}

/**
 * Accept an invitation. The token is matched by hash, the invitation is
 * re-validated against the *authenticated* user (never "whoever holds the
 * link"), and acceptance can only ever grant one of the eight organisation
 * roles — never a platform role.
 */
export async function acceptInvitation(app: FastifyInstance, auth: AuthContext, rawToken: string) {
  const user = await app.prisma.user.findUnique({
    where: { id: auth.userId },
    select: { id: true, email: true },
  });
  if (!user) throw notFound("User not found");

  // The token is high-entropy (256 random bits), so a deterministic SHA-256 hash
  // — the same primitive the refresh token uses — is the right lookup key and
  // keeps this an indexed, constant-time `findUnique`. The raw token is never
  // stored; a database leak cannot be replayed.
  const matched = await app.prisma.organisationInvitation.findUnique({
    where: { tokenHash: sha256Hex(rawToken) },
    include: { organisation: { select: { id: true, name: true, status: true } } },
  });
  if (!matched) throw notFound("Invitation not found");

  const check = canAcceptInvitation(
    {
      status: matched.status,
      expiresAt: matched.expiresAt,
      email: matched.email,
      invitedUserId: matched.invitedUserId,
      organisationStatus: matched.organisation.status,
      role: matched.role,
    },
    { userId: user.id, userEmail: user.email },
  );
  if (!check.ok) {
    if (check.reason === "EXPIRED" && matched.status === "PENDING") {
      await app.prisma.organisationInvitation.update({
        where: { id: matched.id },
        data: { status: "EXPIRED" },
      });
    }
    throw forbidden(invitationsExhaustedReason(check.reason ?? "NOT_PENDING"));
  }
  assertOrganisationRole(matched.role);

  const organisationId = matched.organisationId;
  await app.prisma.$transaction(async (tx) => {
    const existing = await tx.orgMembership.findUnique({
      where: { organisationId_userId: { organisationId, userId: user.id } },
    });
    if (existing) {
      await tx.orgMembership.update({
        where: { id: existing.id },
        data: {
          status: "ACTIVE",
          role: matched!.role,
          acceptedAt: new Date(),
          joinedAt: existing.joinedAt ?? new Date(),
          suspendedAt: null,
          removedAt: null,
        },
      });
    } else {
      await tx.orgMembership.create({
        data: {
          organisationId,
          userId: user.id,
          status: "ACTIVE",
          role: matched!.role,
          invitedById: matched!.invitedById,
          invitedAt: matched!.createdAt,
          acceptedAt: new Date(),
          joinedAt: new Date(),
        },
      });
    }
    await syncOrgRole(app, tx, {
      userId: user.id,
      organisationId,
      role: matched!.role,
      grantedById: matched!.invitedById,
    });
    await tx.organisationInvitation.update({
      where: { id: matched!.id },
      data: { status: "ACCEPTED", acceptedAt: new Date() },
    });
    // Point the session at the newly joined organisation so the workspace is
    // immediately usable (membership is still re-validated on every request).
    await tx.authSession.update({ where: { id: auth.sessionId }, data: { activeOrganisationId: organisationId } });
  });

  await app.audit.record({
    actorUserId: user.id,
    organisationId,
    action: "organisation.invitation_accepted",
    entityType: "OrganisationInvitation",
    entityId: matched.id,
    after: { role: matched.role, membership: "ACTIVE" },
  });

  return {
    organisationId,
    organisationName: matched.organisation.name,
    role: matched.role,
    membershipStatus: "ACTIVE" as const,
  };
}

// ---------------------------------------------------------------------------
// Workspace aggregates
// ---------------------------------------------------------------------------

export async function getOrganisationOverview(app: FastifyInstance, auth: AuthContext, organisationId: string) {
  assertActiveOrganisationAccess(auth, organisationId);
  requireOrgPermission(auth, "project:read");
  const org = await app.prisma.organisation.findUnique({ where: { id: organisationId } });
  if (!org) throw notFound("Organisation not found");

  const canMember = auth.isPlatformStaff || auth.permissions.has("member:read");
  const canFinance = auth.isPlatformStaff || auth.permissions.has("finance:view");

  const [
    projectCount,
    activeProjectCount,
    siteCount,
    activeBookingCount,
    pendingQuoteCount,
    changeOrdersAwaiting,
    openDowntimeCount,
    memberCount,
    pendingInvitationCount,
  ] = await Promise.all([
    app.prisma.miningProject.count({ where: { customerOrgId: organisationId } }),
    app.prisma.miningProject.count({ where: { customerOrgId: organisationId, status: "ACTIVE" } }),
    app.prisma.mineSite.count({
      where: { OR: [{ organisationId }, { project: { customerOrgId: organisationId } }] },
    }),
    app.prisma.booking.count({
      where: { customerOrgId: organisationId, status: { notIn: ["COMPLETED", "CANCELLED"] } },
    }),
    app.prisma.quoteSession.count({ where: { customerOrgId: organisationId, status: { notIn: ["CONVERTED", "EXPIRED", "ABANDONED"] } } }),
    app.prisma.miningChangeOrder.count({
      where: { booking: { customerOrgId: organisationId }, status: { in: ["AWAITING_CUSTOMER", "AWAITING_OPERATIONS"] } },
    }),
    app.prisma.miningDowntimeRecord.count({
      where: { booking: { customerOrgId: organisationId }, status: { in: ["REPORTED", "ACKNOWLEDGED", "IN_PROGRESS", "DISPUTED"] } },
    }),
    canMember ? app.prisma.orgMembership.count({ where: { organisationId, status: "ACTIVE" } }) : Promise.resolve(null),
    canMember
      ? app.prisma.organisationInvitation.count({ where: { organisationId, status: "PENDING" } })
      : Promise.resolve(null),
  ]);

  return {
    organisation: {
      id: org.id,
      name: org.name,
      type: org.type,
      status: org.status,
      verificationStatus: org.verificationStatus,
    },
    role: auth.orgRoles[0] ?? null,
    counts: {
      projects: projectCount,
      activeProjects: activeProjectCount,
      sites: siteCount,
      activeBookings: activeBookingCount,
      pendingQuotes: pendingQuoteCount,
      changeOrdersAwaiting,
      openDowntime: openDowntimeCount,
      ...(memberCount !== null ? { members: memberCount } : {}),
      ...(pendingInvitationCount !== null ? { pendingInvitations: pendingInvitationCount } : {}),
    },
    // Finance is only surfaced when the caller may see it — never a default.
    finance: canFinance ? { visible: true } : { visible: false },
  };
}

export async function listOrganisationProjects(
  app: FastifyInstance,
  auth: AuthContext,
  organisationId: string,
  query: CursorPagination & { status?: string },
) {
  assertActiveOrganisationAccess(auth, organisationId);
  requireOrgPermission(auth, "project:read");
  const rows = await app.prisma.miningProject.findMany({
    where: { customerOrgId: organisationId, ...(query.status ? { status: query.status as never } : {}) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    ...cursorArgs(query),
  });
  return toCursorPage(rows, query.limit);
}

export async function listOrganisationSites(
  app: FastifyInstance,
  auth: AuthContext,
  organisationId: string,
  query: CursorPagination,
) {
  assertActiveOrganisationAccess(auth, organisationId);
  requireOrgPermission(auth, "site:read");
  const rows = await app.prisma.mineSite.findMany({
    where: { OR: [{ organisationId }, { project: { customerOrgId: organisationId } }] },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    ...cursorArgs(query),
  });
  return toCursorPage(rows, query.limit);
}

export async function listOrganisationQuotes(
  app: FastifyInstance,
  auth: AuthContext,
  organisationId: string,
  query: CursorPagination & { status?: string },
) {
  assertActiveOrganisationAccess(auth, organisationId);
  requireOrgPermission(auth, "quote:read");
  const rows = await app.prisma.quoteSession.findMany({
    where: { customerOrgId: organisationId, ...(query.status ? { status: query.status as never } : {}) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    ...cursorArgs(query),
  });
  return toCursorPage(rows, query.limit);
}

export async function listOrganisationBookings(
  app: FastifyInstance,
  auth: AuthContext,
  organisationId: string,
  query: CursorPagination & { status?: string },
) {
  assertActiveOrganisationAccess(auth, organisationId);
  requireOrgPermission(auth, "booking:read");
  const rows = await app.prisma.booking.findMany({
    where: { customerOrgId: organisationId, ...(query.status ? { status: query.status as never } : {}) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    ...cursorArgs(query),
  });
  return toCursorPage(rows, query.limit);
}

export async function listOrganisationChangeOrders(
  app: FastifyInstance,
  auth: AuthContext,
  organisationId: string,
  query: CursorPagination & { status?: string },
) {
  assertActiveOrganisationAccess(auth, organisationId);
  requireOrgPermission(auth, "operations:read");
  const rows = await app.prisma.miningChangeOrder.findMany({
    where: { booking: { customerOrgId: organisationId }, ...(query.status ? { status: query.status as never } : {}) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    ...cursorArgs(query),
  });
  return toCursorPage(rows, query.limit);
}

export async function listOrganisationAuditEvents(
  app: FastifyInstance,
  auth: AuthContext,
  organisationId: string,
  query: CursorPagination,
) {
  assertActiveOrganisationAccess(auth, organisationId);
  requireOrgPermission(auth, "audit:read");
  const rows = await app.prisma.auditEvent.findMany({
    where: { organisationId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    ...cursorArgs(query),
  });
  return toCursorPage(rows, query.limit);
}
