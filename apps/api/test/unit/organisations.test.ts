import test from "node:test";
import assert from "node:assert/strict";
import {
  PERMISSIONS,
  ORG_ROLE_PERMISSIONS,
  ORGANISATION_MEMBER_ROLES,
  organisationRoleHasPermission,
  permissionsForOrgRoles,
  isOrganisationRole,
  isPlatformRole,
  roleHasPermission,
  canAcceptInvitation,
  invitationsExhaustedReason,
  isInvitationExpired,
  invitationExpiry,
  invitationMatchesUser,
  INVITATION_TTL_DAYS,
  isMembershipUsable,
  canTransitionMembership,
  wouldOrphanOrganisation,
  isSelfRoleChange,
  MEMBERSHIP_STATUSES,
  type OrganisationRole,
} from "@abuja/shared";

/**
 * Organisation membership policy — unit suite (multi-user accounts, §19).
 *
 * These pin the invariants the service layer relies on, with no Prisma or
 * Fastify: the organisation role → permission matrix, the invitation identity /
 * single-use / expiry rules, the membership lifecycle, last-owner protection and
 * the self-role-change guard.
 */

const ORG_ROLES = ORGANISATION_MEMBER_ROLES as readonly OrganisationRole[];

// ---------------------------------------------------------------------------
// Role → permission matrix
// ---------------------------------------------------------------------------

test("every organisation role's permissions are drawn from the known permission set", () => {
  const known = new Set<string>(PERMISSIONS);
  for (const role of ORG_ROLES) {
    for (const p of ORG_ROLE_PERMISSIONS[role]) {
      assert.ok(known.has(p), `organisation role ${role} references unknown permission ${p}`);
    }
  }
});

test("only ORGANISATION_OWNER can manage members", () => {
  for (const role of ORG_ROLES) {
    assert.equal(
      organisationRoleHasPermission(role, "member:manage"),
      role === "ORGANISATION_OWNER",
      `member:manage must be owner-only (checked ${role})`,
    );
  }
});

test("maker-checker: requesters cannot approve quotes or change orders, approvers cannot create requests", () => {
  // Requester raises the request; approver decides it.
  assert.equal(organisationRoleHasPermission("PROCUREMENT_REQUESTER", "request:create"), true);
  assert.equal(organisationRoleHasPermission("PROCUREMENT_REQUESTER", "quote:approve"), false);
  assert.equal(organisationRoleHasPermission("PROCUREMENT_REQUESTER", "change_order:approve"), false);

  assert.equal(organisationRoleHasPermission("PROCUREMENT_APPROVER", "quote:approve"), true);
  assert.equal(organisationRoleHasPermission("PROCUREMENT_APPROVER", "change_order:approve"), true);
  assert.equal(organisationRoleHasPermission("PROCUREMENT_APPROVER", "request:create"), false);
});

test("FINANCE_REVIEWER can view money but holds no payout, refund or ledger permission", () => {
  assert.equal(organisationRoleHasPermission("FINANCE_REVIEWER", "finance:view"), true);
  const moneyMoving = ["payout:release", "payout:approve", "payout:initiate", "refund:manage", "refund:approve", "ledger:adjust"];
  for (const p of moneyMoving) {
    assert.equal(
      roleHasPermission("FINANCE_REVIEWER", p as never),
      false,
      `FINANCE_REVIEWER must not hold ${p}`,
    );
  }
});

test("READ_ONLY_STAKEHOLDER receives no mutation capability", () => {
  const forbidden = [
    "member:invite",
    "member:manage",
    "project:create",
    "site:create",
    "request:create",
    "quote:create",
    "quote:approve",
    "booking:create",
    "change_order:request",
    "change_order:approve",
    "operations:record",
    "finance:approve",
    "document:manage",
    "audit:read",
  ];
  for (const p of forbidden) {
    assert.equal(
      organisationRoleHasPermission("READ_ONLY_STAKEHOLDER", p as never),
      false,
      `read-only stakeholder must not hold ${p}`,
    );
  }
  // ...but it can see the workspace.
  assert.equal(organisationRoleHasPermission("READ_ONLY_STAKEHOLDER", "project:read"), true);
  assert.equal(organisationRoleHasPermission("READ_ONLY_STAKEHOLDER", "booking:read"), true);
});

// ---------------------------------------------------------------------------
// Platform vs organisation roles
// ---------------------------------------------------------------------------

test("organisation roles are never platform roles", () => {
  for (const role of ORG_ROLES) {
    assert.equal(isOrganisationRole(role), true);
    assert.equal(isPlatformRole(role), false, `${role} must not be a platform role`);
  }
});

test("provider and self-service roles are not organisation roles", () => {
  for (const role of ["MACHINE_OWNER", "OPERATOR", "LOWBED_PROVIDER", "PDI_TECHNICIAN", "CUSTOMER", "COMPANY_ADMIN"] as const) {
    assert.equal(isOrganisationRole(role), false, `${role} must not be an organisation role`);
  }
});

test("active organisation selection: only the active organisation's roles grant permissions", () => {
  const asOwner = permissionsForOrgRoles(["ORGANISATION_OWNER"]);
  assert.ok(asOwner.has("member:manage"));
  assert.ok(asOwner.has("finance:view"));

  // A member acting with no organisation role (e.g. the wrong org is active)
  // receives nothing — org permissions never leak across a switch.
  assert.equal(permissionsForOrgRoles([]).size, 0);

  // A different organisation's role grants its own set, not the owner's.
  const asStakeholder = permissionsForOrgRoles(["READ_ONLY_STAKEHOLDER"]);
  assert.equal(asStakeholder.has("member:manage"), false);
  assert.equal(asStakeholder.has("project:read"), true);

  // Non-organisation roles contribute nothing to the organisation permission set.
  assert.equal(permissionsForOrgRoles(["CUSTOMER", "MACHINE_OWNER"]).size, 0);
});

// ---------------------------------------------------------------------------
// Invitation fixtures
// ---------------------------------------------------------------------------

const future = () => new Date(Date.now() + 60_000);
const past = () => new Date(Date.now() - 60_000);

function invitation(over: Partial<Parameters<typeof canAcceptInvitation>[0]> = {}) {
  return {
    status: "PENDING",
    expiresAt: future(),
    email: "invitee@example.test",
    invitedUserId: null as string | null,
    organisationStatus: "ACTIVE",
    role: "PROJECT_MANAGER",
    ...over,
  };
}

// ---------------------------------------------------------------------------
// Invitation lifecycle
// ---------------------------------------------------------------------------

test("invitation expiry: an invitation expires at or past its expiry instant", () => {
  assert.equal(isInvitationExpired(future()), false);
  assert.equal(isInvitationExpired(past()), true);
  assert.equal(isInvitationExpired(new Date()), true);
});

test("invitationExpiry is TTL days ahead", () => {
  const now = new Date();
  const exp = invitationExpiry(now);
  assert.equal(exp.getTime(), now.getTime() + INVITATION_TTL_DAYS * 86_400_000);
});

test("a pending, unexpired invitation for the right user is accepted", () => {
  const check = canAcceptInvitation(invitation(), { userId: "u1", userEmail: "invitee@example.test" });
  assert.equal(check.ok, true);
});

test("an invitation is single-use: an already-accepted invitation is refused", () => {
  const check = canAcceptInvitation(invitation({ status: "ACCEPTED" }), {
    userId: "u1",
    userEmail: "invitee@example.test",
  });
  assert.equal(check.ok, false);
  assert.equal(check.reason, "NOT_PENDING");
});

test("an expired or revoked invitation is refused", () => {
  assert.equal(canAcceptInvitation(invitation({ expiresAt: past() }), { userId: "u1", userEmail: "invitee@example.test" }).reason, "EXPIRED");
  assert.equal(canAcceptInvitation(invitation({ status: "REVOKED" }), { userId: "u1", userEmail: "invitee@example.test" }).reason, "REVOKED");
});

test("an invitation cannot be accepted for an inactive organisation or an invalid role", () => {
  assert.equal(
    canAcceptInvitation(invitation({ organisationStatus: "ARCHIVED" }), { userId: "u1", userEmail: "invitee@example.test" }).reason,
    "ORG_NOT_ACTIVE",
  );
  assert.equal(
    canAcceptInvitation(invitation({ role: "SUPER_ADMIN" }), { userId: "u1", userEmail: "invitee@example.test" }).reason,
    "INVALID_ROLE",
  );
});

test("a forwarded invitation cannot be accepted by the wrong user", () => {
  const check = canAcceptInvitation(invitation(), { userId: "someone-else", userEmail: "other@example.test" });
  assert.equal(check.ok, false);
  assert.equal(check.reason, "WRONG_USER");
});

test("identity matches on invitedUserId or verified email (case-insensitive)", () => {
  assert.equal(invitationMatchesUser({ email: "x@y.z", invitedUserId: "u9" }, { userId: "u9", userEmail: null }), true);
  assert.equal(invitationMatchesUser({ email: "Invitee@Example.Test", invitedUserId: null }, { userId: "u1", userEmail: "invitee@example.test" }), true);
  assert.equal(invitationMatchesUser({ email: "invitee@example.test", invitedUserId: null }, { userId: "u1", userEmail: null }), false);
});

test("every rejection reason maps to a human-readable message", () => {
  for (const reason of ["EXPIRED", "REVOKED", "DECLINED", "WRONG_USER", "ORG_NOT_ACTIVE", "INVALID_ROLE", "NOT_PENDING"] as const) {
    const msg = invitationsExhaustedReason(reason);
    assert.equal(typeof msg, "string");
    assert.ok(msg.length > 0);
  }
});

// ---------------------------------------------------------------------------
// Membership lifecycle
// ---------------------------------------------------------------------------

test("only an ACTIVE membership grants organisation access", () => {
  for (const status of MEMBERSHIP_STATUSES) {
    assert.equal(isMembershipUsable(status), status === "ACTIVE", `status ${status}`);
  }
});

test("membership transitions are constrained (removed and declined are terminal)", () => {
  assert.equal(canTransitionMembership("ACTIVE", "SUSPENDED"), true);
  assert.equal(canTransitionMembership("SUSPENDED", "ACTIVE"), true);
  assert.equal(canTransitionMembership("ACTIVE", "REMOVED"), true);
  assert.equal(canTransitionMembership("REMOVED", "ACTIVE"), false);
  assert.equal(canTransitionMembership("DECLINED", "ACTIVE"), false);
});

// ---------------------------------------------------------------------------
// Last-owner protection & self-role-change guard
// ---------------------------------------------------------------------------

test("an organisation must retain at least one active owner", () => {
  // Suspending/removing/demoting the sole owner is refused.
  assert.equal(wouldOrphanOrganisation("SUSPEND", true, 0), true);
  assert.equal(wouldOrphanOrganisation("REMOVE", true, 0), true);
  assert.equal(wouldOrphanOrganisation("CHANGE_ROLE", true, 0), true);
  // With another active owner it is allowed.
  assert.equal(wouldOrphanOrganisation("REMOVE", true, 1), false);
  // A non-owner target is never an orphaning action.
  assert.equal(wouldOrphanOrganisation("REMOVE", false, 0), false);
});

test("a member may never change their own role (self-elevation guard)", () => {
  assert.equal(isSelfRoleChange("u1", "u1"), true);
  assert.equal(isSelfRoleChange("u1", "u2"), false);
});
