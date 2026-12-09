/**
 * Organisation membership policy (multi-user accounts).
 *
 * Pure, dependency-free rules shared by the API and its tests. This module
 * holds the *policy* — the invariants that must hold regardless of which route
 * or UI calls them:
 *
 *   * the invitation lifecycle (issue, accept, decline, revoke, expire) and the
 *     safety rules an acceptance must satisfy;
 *   * the membership lifecycle (invited, active, suspended, removed, declined);
 *   * the last-owner protection rule.
 *
 * Nothing here touches Prisma or Fastify. The service layer applies these rules
 * inside a transaction; the tests pin them directly.
 */

import { ORGANISATION_MEMBER_ROLES, type OrganisationRole } from "./rbac.js";

export const ORGANISATION_ROLE_LABELS: Record<OrganisationRole, string> = {
  ORGANISATION_OWNER: "Organisation owner",
  PROJECT_MANAGER: "Project manager",
  SITE_MANAGER: "Site manager",
  PROCUREMENT_REQUESTER: "Procurement requester",
  PROCUREMENT_APPROVER: "Procurement approver",
  OPERATIONS_COORDINATOR: "Operations coordinator",
  FINANCE_REVIEWER: "Finance reviewer",
  READ_ONLY_STAKEHOLDER: "Read-only stakeholder",
};

export function isOrganisationMemberRole(value: string): value is OrganisationRole {
  return (ORGANISATION_MEMBER_ROLES as readonly string[]).includes(value);
}

// ===========================================================================
// Invitations
// ===========================================================================

/** Invitations are valid for this many days unless a shorter window is passed. */
export const INVITATION_TTL_DAYS = 14;

/** Terminal invitation states — a decided invitation can never be re-decided. */
export const INVITATION_TERMINAL_STATUSES = ["ACCEPTED", "DECLINED", "REVOKED", "EXPIRED"] as const;
export type InvitationStatus = "PENDING" | (typeof INVITATION_TERMINAL_STATUSES)[number];

export function isInvitationTerminal(status: InvitationStatus): boolean {
  return status !== "PENDING";
}

/** Human-readable reason an invitation could not be accepted (for the API/UI). */
export function invitationsExhaustedReason(reason: InvitationRejection): string {
  switch (reason) {
    case "EXPIRED":
      return "This invitation has expired. Ask the organisation owner to resend it.";
    case "REVOKED":
      return "This invitation has been revoked.";
    case "DECLINED":
      return "This invitation was declined.";
    case "WRONG_USER":
      return "This invitation is for a different user. Sign in with the invited account.";
    case "ORG_NOT_ACTIVE":
      return "The organisation is not currently active.";
    case "INVALID_ROLE":
      return "This invitation requests an invalid role.";
    case "NOT_PENDING":
    default:
      return "This invitation has already been used.";
  }
}

export interface InvitationLike {
  status: string;
  expiresAt: Date | string;
  email: string;
  invitedUserId?: string | null;
  organisationStatus?: string | null;
  role: string;
}

export interface InvitationAcceptanceContext {
  /** The authenticated user accepting. */
  userId: string;
  /** The authenticated user's verified email (may be null). */
  userEmail: string | null;
  now?: Date;
}

export type InvitationRejection =
  | "NOT_PENDING"
  | "EXPIRED"
  | "REVOKED"
  | "DECLINED"
  | "WRONG_USER"
  | "ORG_NOT_ACTIVE"
  | "INVALID_ROLE";

export interface InvitationCheck {
  ok: boolean;
  reason?: InvitationRejection;
}

/**
 * Verify an invitation is safe to accept. Order matters: a caller gets the most
 * specific actionable reason (expiry before identity) so the UI can guide them.
 *
 * Identity rule: the invitation must name the user (by `invitedUserId`) or the
 * user's verified email must match the invited email. There is no "anyone with
 * the link" path — possession of the opaque token is never sufficient on its
 * own, which is what stops a forwarded link from granting membership.
 */
export function canAcceptInvitation(inv: InvitationLike, ctx: InvitationAcceptanceContext): InvitationCheck {
  const now = ctx.now ?? new Date();
  if (inv.status === "REVOKED") return { ok: false, reason: "REVOKED" };
  if (inv.status === "DECLINED") return { ok: false, reason: "DECLINED" };
  if (inv.status === "EXPIRED") return { ok: false, reason: "EXPIRED" };
  if (inv.status !== "PENDING") return { ok: false, reason: "NOT_PENDING" };
  if (isInvitationExpired(inv.expiresAt, now)) return { ok: false, reason: "EXPIRED" };
  if (inv.organisationStatus && inv.organisationStatus !== "ACTIVE") {
    return { ok: false, reason: "ORG_NOT_ACTIVE" };
  }
  if (!isOrganisationMemberRole(inv.role)) return { ok: false, reason: "INVALID_ROLE" };
  if (!invitationMatchesUser(inv, ctx)) return { ok: false, reason: "WRONG_USER" };
  return { ok: true };
}

/** An invitation has expired when `now` is at or past its expiry instant. */
export function isInvitationExpired(expiresAt: Date | string, now: Date = new Date()): boolean {
  const at = typeof expiresAt === "string" ? new Date(expiresAt) : expiresAt;
  return at.getTime() <= now.getTime();
}

/**
 * The acceptance identity rule, isolated for testing: an invitation is for a
 * user when it names them directly or its (case-insensitive) email matches the
 * user's verified email.
 */
export function invitationMatchesUser(
  inv: Pick<InvitationLike, "email" | "invitedUserId">,
  ctx: Pick<InvitationAcceptanceContext, "userId" | "userEmail">,
): boolean {
  if (inv.invitedUserId && inv.invitedUserId === ctx.userId) return true;
  const invited = inv.email?.trim().toLowerCase();
  const actual = ctx.userEmail?.trim().toLowerCase();
  return Boolean(invited) && Boolean(actual) && invited === actual;
}

/** Expiry instant for a freshly issued invitation. */
export function invitationExpiry(now: Date = new Date(), ttlDays: number = INVITATION_TTL_DAYS): Date {
  return new Date(now.getTime() + ttlDays * 86_400_000);
}

// ===========================================================================
// Membership lifecycle
// ===========================================================================

export const MEMBERSHIP_STATUSES = ["INVITED", "ACTIVE", "SUSPENDED", "REMOVED", "DECLINED"] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

/** Only an ACTIVE membership grants organisation access. */
export function isMembershipUsable(status: string): boolean {
  return status === "ACTIVE";
}

/**
 * Legal membership transitions. ACCEPTED invitations move INVITED -> ACTIVE; a
 * removed or declined membership is terminal (a new invitation is required to
 * rejoin, which keeps a clean audit trail instead of resurrecting old rows).
 */
export const MEMBERSHIP_TRANSITIONS: Record<MembershipStatus, MembershipStatus[]> = {
  INVITED: ["ACTIVE", "REMOVED", "DECLINED"],
  ACTIVE: ["SUSPENDED", "REMOVED"],
  SUSPENDED: ["ACTIVE", "REMOVED"],
  REMOVED: [],
  DECLINED: [],
};

export function canTransitionMembership(from: MembershipStatus, to: MembershipStatus): boolean {
  return MEMBERSHIP_TRANSITIONS[from].includes(to);
}

export type MembershipAction = "SUSPEND" | "REMOVE" | "CHANGE_ROLE";

/**
 * Last-owner protection. An organisation must always retain at least one active
 * owner: a suspend/remove (or a demotion via role change) that would leave zero
 * active owners is refused. `otherActiveOwnerCount` counts *other* active owners.
 */
export function wouldOrphanOrganisation(
  action: MembershipAction,
  targetIsActiveOwner: boolean,
  otherActiveOwnerCount: number,
): boolean {
  // Every dangerous action on the sole remaining active owner is refused; the
  // action name is kept for the audit reason and future divergence (e.g. a
  // "transfer ownership" action that is always allowed).
  void action;
  if (!targetIsActiveOwner) return false;
  return otherActiveOwnerCount < 1;
}

/** A member may never change their own role (self-elevation guard). */
export function isSelfRoleChange(actorUserId: string, targetUserId: string): boolean {
  return actorUserId === targetUserId;
}
