/**
 * Role-based access control matrix.
 *
 * Roles are grouped by the organisation type they belong to, but a single user
 * can hold multiple role assignments (e.g. a contractor admin who is also a
 * personal customer). Keep this table as the single source of truth for
 * authorisation decisions; route handlers reference permissions, never roles.
 */

export const ROLES = [
  // Platform staff
  "SUPER_ADMIN",
  "OPERATIONS_AGENT",
  "FINANCE_ADMIN",
  "COMPLIANCE_ADMIN",
  // Org-scoped roles
  "COMPANY_ADMIN",
  "CUSTOMER",
  "MACHINE_OWNER",
  "OPERATOR",
  "LOWBED_PROVIDER",
  "PDI_TECHNICIAN",
  // Customer-organisation roles (multi-user accounts). A user holds one of these
  // *through* an organisation membership; they are never platform roles.
  "ORGANISATION_OWNER",
  "PROJECT_MANAGER",
  "SITE_MANAGER",
  "PROCUREMENT_REQUESTER",
  "PROCUREMENT_APPROVER",
  "OPERATIONS_COORDINATOR",
  "FINANCE_REVIEWER",
  "READ_ONLY_STAKEHOLDER",
] as const;

export type Role = (typeof ROLES)[number];

/**
 * The eight customer-organisation roles. Kept as a named list so the auth
 * pipeline can tell an organisation role (scoped to the active organisation)
 * apart from a platform role (cross-tenant) and a self-service provider role.
 */
export const ORGANISATION_MEMBER_ROLES = [
  "ORGANISATION_OWNER",
  "PROJECT_MANAGER",
  "SITE_MANAGER",
  "PROCUREMENT_REQUESTER",
  "PROCUREMENT_APPROVER",
  "OPERATIONS_COORDINATOR",
  "FINANCE_REVIEWER",
  "READ_ONLY_STAKEHOLDER",
] as const;
export type OrganisationRole = (typeof ORGANISATION_MEMBER_ROLES)[number];

export function isOrganisationRole(role: Role): role is OrganisationRole {
  return (ORGANISATION_MEMBER_ROLES as readonly string[]).includes(role);
}

export const ORGANISATION_TYPES = ["INDIVIDUAL", "CONTRACTOR", "SUPPLIER", "PLATFORM"] as const;
export type OrganisationType = (typeof ORGANISATION_TYPES)[number];

export const PERMISSIONS = [
  "org:read",
  "org:manage",
  "user:read",
  "user:invite",
  "user:manage",
  "location:read",
  "location:manage",
  "catalogue:read",
  "catalogue:manage",
  "supplier:read",
  "supplier:manage",
  "supplier:verify",
  // Self-service supply onboarding: a signed-in user managing their own
  // supplier/operator/lowbed profiles and listings (brief §4.2, directory).
  "onboarding:self",
  "machine:read",
  "machine:manage",
  "operator:read",
  "operator:manage",
  "lowbed:read",
  "lowbed:manage",
  "technician:read",
  "technician:manage",
  "availability:read",
  "availability:manage",
  "quote:create",
  "quote:read",
  "hold:create",
  "hold:manage",
  "booking:create",
  "booking:read",
  "booking:manage",
  "pdi:read",
  "pdi:assign",
  "pdi:submit",
  "dispatch:read",
  "dispatch:update",
  "checkpoint:submit",
  "payment:initiate",
  "payment:read",
  "payment:manage",
  "ledger:read",
  "payout:read",
  "payout:release",
  "payout:approve",
  "refund:manage",
  "refund:approve",
  "dispute:open",
  "dispute:read",
  "dispute:manage",
  "audit:read",
  "report:read",
  "config:read",
  "config:manage",
  "override:execute",
  // Background-job console (Workstream B).
  "job:read",
  "job:manage",
  // Observability board (Workstream H).
  "observability:read",
  // Feature flags & staged rollouts (Workstream I).
  "flag:read",
  "flag:manage",
  // Controlled-pilot tooling (Workstream K).
  "pilot:read",
  "pilot:manage",
  // Admin-controls hardening — maker-checker, audit, PII, ledger, reconciliation.
  // Kept colon-style to match the existing convention (the prompt's dotted
  // `admin.*` names are mapped to these in docs/permission-matrix.md).
  "approval:read",
  "approval:initiate",
  "approval:approve",
  "approval:reject",
  "audit:export",
  "pii:reveal",
  "pii:download",
  "ledger:adjust",
  "reconciliation:view",
  "reconciliation:resolve",
  "user:suspend",
  "user:reinstate",
  "kyc:approve",
  "payout:initiate",
  "refund:initiate",
  // Mining operating vertical (additive). Mining reuses the platform's existing
  // booking/payment/ops foundations; these permissions only gate the mining
  // project, site, compliance and operations surfaces.
  "mining:read",
  /** Create and manage the caller's own mining projects and mine sites. */
  "mining:project",
  /** Record shift logs, production, check-ins, events and downtime. */
  "mining:operate",
  /** Platform management: requirements, compliance verification, maintenance. */
  "mining:manage",
  /** Decide operations approvals on mining change orders and releases. */
  "mining:approve",
  // Customer-organisation workspace (multi-user accounts). These are the
  // organisation-scoped capabilities a customer organisation member can hold.
  // They are deliberately NOT the platform `org:*`/`user:*` permissions: an
  // organisation owner manages their *members*, never platform staff.
  "member:read",
  "member:invite",
  "member:manage",
  "project:create",
  "project:read",
  "project:manage",
  "site:create",
  "site:read",
  "site:manage",
  /** Raise a machinery/equipment request. */
  "request:create",
  "request:read",
  /** Approve a quote raised within the organisation. */
  "quote:approve",
  /** Request a booking extension / change order. */
  "booking:extend",
  "change_order:request",
  "change_order:approve",
  "operations:read",
  "operations:record",
  "finance:view",
  "finance:approve",
  "document:manage",
  // Financial control centre (audit remediation). Colon-style to match the rest.
  // Reading money is separated from configuring, moving and configuring tax.
  "financial:read",
  "pricing:read",
  "pricing:manage",
  "pricing:approve",
  "profitability:read",
  "payables:read",
  "settlement:manage",
  "tax:manage",
  "cost:manage",
  "funds:custody:manage",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const ALL_PERMISSIONS: Permission[] = [...PERMISSIONS];

const CUSTOMER_PERMISSIONS: Permission[] = [
  "org:read",
  "user:read",
  "location:read",
  "catalogue:read",
  // Any signed-in user may onboard as an operator or machine/lowbed owner.
  "onboarding:self",
  "machine:read",
  "operator:read",
  "availability:read",
  "quote:create",
  "quote:read",
  "hold:create",
  "booking:create",
  "booking:read",
  "payment:initiate",
  "payment:read",
  "pdi:read",
  "dispatch:read",
  "checkpoint:submit",
  "dispute:open",
  "dispute:read",
  // Mining: customers read mining data and manage their own projects/sites.
  "mining:read",
  "mining:project",
];

const COMPANY_ADMIN_PERMISSIONS: Permission[] = [
  ...CUSTOMER_PERMISSIONS,
  "org:manage",
  "user:invite",
  "user:manage",
  "report:read",
];

// ---------------------------------------------------------------------------
// Customer-organisation role → permission matrix (multi-user accounts)
// ---------------------------------------------------------------------------

/**
 * The shared reading set every organisation member holds. Everything a member
 * can *see* starts here; each role then adds the capabilities it needs. The
 * read-only stakeholder is exactly this set and nothing more.
 */
const ORG_MEMBER_BASE: Permission[] = [
  "org:read",
  "user:read",
  "member:read",
  "project:read",
  "site:read",
  "quote:read",
  "booking:read",
  "operations:read",
  "report:read",
  "mining:read",
];

/**
 * The single source of truth for organisation authorisation. Each of the eight
 * organisation roles maps to an explicit permission set; route handlers check
 * permissions (never roles) so this table is the contract the tests pin.
 *
 * Deliberate separations:
 *  * only ORGANISATION_OWNER holds `member:manage` (and no role can grant
 *    itself a role — that is enforced in the service, not here);
 *  * `quote:approve` / `change_order:approve` are held by the approver roles
 *    but not by the requester roles, so maker-checker cannot be bypassed;
 *  * FINANCE_REVIEWER can `finance:view` but never holds any payout/release
 *    permission, so viewing money is not the same as moving it.
 */
export const ORG_ROLE_PERMISSIONS: Record<OrganisationRole, Permission[]> = {
  ORGANISATION_OWNER: [
    ...ORG_MEMBER_BASE,
    "org:manage",
    "member:invite",
    "member:manage",
    "project:create",
    "project:manage",
    "site:create",
    "site:manage",
    "request:create",
    "request:read",
    "quote:create",
    "quote:approve",
    "booking:create",
    "booking:extend",
    "change_order:request",
    "change_order:approve",
    "operations:record",
    "finance:view",
    "finance:approve",
    "profitability:read",
    "document:manage",
    "audit:read",
    "mining:project",
  ],
  PROJECT_MANAGER: [
    ...ORG_MEMBER_BASE,
    "project:create",
    "project:manage",
    "site:create",
    "site:manage",
    "request:create",
    "request:read",
    "quote:create",
    "booking:create",
    "booking:extend",
    "change_order:request",
    "operations:record",
    "document:manage",
    "mining:project",
  ],
  SITE_MANAGER: [
    ...ORG_MEMBER_BASE,
    "site:manage",
    "operations:record",
    "document:manage",
    "mining:operate",
  ],
  PROCUREMENT_REQUESTER: [
    ...ORG_MEMBER_BASE,
    "request:create",
    "request:read",
    "quote:create",
    "mining:project",
  ],
  PROCUREMENT_APPROVER: [
    ...ORG_MEMBER_BASE,
    "request:read",
    "quote:approve",
    "change_order:approve",
    "finance:view",
    "mining:approve",
  ],
  OPERATIONS_COORDINATOR: [
    ...ORG_MEMBER_BASE,
    "operations:record",
    "booking:extend",
    "change_order:request",
    "mining:operate",
  ],
  FINANCE_REVIEWER: [...ORG_MEMBER_BASE, "finance:view", "profitability:read", "audit:read"],
  READ_ONLY_STAKEHOLDER: [...ORG_MEMBER_BASE],
};

export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  SUPER_ADMIN: ALL_PERMISSIONS,
  OPERATIONS_AGENT: [
    "org:read",
    "location:read",
    "catalogue:read",
    "supplier:read",
    "supplier:verify",
    "machine:read",
    "machine:manage",
    "operator:read",
    "operator:manage",
    "lowbed:read",
    "lowbed:manage",
    "technician:read",
    "technician:manage",
    "availability:read",
    "availability:manage",
    "quote:read",
    "hold:manage",
    "booking:read",
    "booking:manage",
    "pdi:read",
    "pdi:assign",
    "dispatch:read",
    "dispatch:update",
    "payment:read",
    "payout:read",
    "dispute:read",
    "dispute:manage",
    "audit:read",
    "report:read",
    "config:read",
    "override:execute",
    "job:read",
    "job:manage",
    "observability:read",
    "flag:read",
    "flag:manage",
    "pilot:read",
    "pilot:manage",
    // Admin-controls: operations can raise and decide operational approvals.
    "approval:read",
    "approval:initiate",
    "approval:approve",
    "approval:reject",
    "pii:reveal",
    "reconciliation:view",
    "user:suspend",
    "user:reinstate",
    // Mining: operations run mining projects, sites, compliance and live ops.
    "mining:read",
    "mining:manage",
    "mining:operate",
    "mining:approve",
  ],
  FINANCE_ADMIN: [
    "org:read",
    "booking:read",
    "payment:read",
    "payment:manage",
    "ledger:read",
    "payout:read",
    "payout:release",
    "payout:approve",
    "payout:initiate",
    "refund:manage",
    "refund:approve",
    "refund:initiate",
    "dispute:read",
    "audit:read",
    "audit:export",
    "report:read",
    "config:read",
    "job:read",
    "observability:read",
    "pilot:read",
    // Admin-controls: finance owns maker-checker, the ledger and recon.
    "approval:read",
    "approval:initiate",
    "approval:approve",
    "approval:reject",
    "pii:reveal",
    "ledger:adjust",
    "reconciliation:view",
    "reconciliation:resolve",
    // Financial control centre (audit remediation): finance owns pricing rules,
    // profitability, payables, settlement and tax configuration.
    "financial:read",
    "pricing:read",
    "pricing:manage",
    "pricing:approve",
    "profitability:read",
    "payables:read",
    "settlement:manage",
    "tax:manage",
    "cost:manage",
    "funds:custody:manage",
    // Mining: finance reads mining financials & reconciliation.
    "mining:read",
  ],
  COMPLIANCE_ADMIN: [
    "org:read",
    "supplier:read",
    "supplier:verify",
    "machine:read",
    "operator:read",
    "lowbed:read",
    "technician:read",
    "audit:read",
    "audit:export",
    "report:read",
    "observability:read",
    "pilot:read",
    // Admin-controls: compliance owns KYC approval and full PII access.
    "approval:read",
    "approval:initiate",
    "approval:approve",
    "approval:reject",
    "pii:reveal",
    "pii:download",
    "kyc:approve",
    "reconciliation:view",
    // Mining: compliance verifies site requirements and provider eligibility.
    "mining:read",
    "mining:manage",
  ],
  COMPANY_ADMIN: COMPANY_ADMIN_PERMISSIONS,
  CUSTOMER: CUSTOMER_PERMISSIONS,
  MACHINE_OWNER: [
    "org:read",
    "onboarding:self",
    "machine:read",
    "machine:manage",
    "operator:read",
    "availability:read",
    "availability:manage",
    "quote:read",
    "booking:read",
    "dispatch:read",
    "payout:read",
    // Mining: owners see their mining-eligible machines and assignments.
    "mining:read",
  ],
  OPERATOR: [
    "org:read",
    "onboarding:self",
    "booking:read",
    "dispatch:read",
    "dispatch:update",
    "checkpoint:submit",
    // Mining: operators record shift logs, production and check-ins.
    "mining:read",
    "mining:operate",
  ],
  LOWBED_PROVIDER: [
    "org:read",
    "onboarding:self",
    "lowbed:read",
    "lowbed:manage",
    "availability:read",
    "availability:manage",
    "booking:read",
    "dispatch:read",
    "dispatch:update",
    // Mining: lowbed providers see mining mobilisation jobs.
    "mining:read",
  ],
  PDI_TECHNICIAN: [
    "org:read",
    "onboarding:self",
    "pdi:read",
    "pdi:submit",
    "booking:read",
    "dispatch:read",
    "dispatch:update",
    // Mining: technicians see assigned mining inspections.
    "mining:read",
    "mining:operate",
  ],
  // Customer-organisation roles resolve through the same single-source matrix.
  ORGANISATION_OWNER: ORG_ROLE_PERMISSIONS.ORGANISATION_OWNER,
  PROJECT_MANAGER: ORG_ROLE_PERMISSIONS.PROJECT_MANAGER,
  SITE_MANAGER: ORG_ROLE_PERMISSIONS.SITE_MANAGER,
  PROCUREMENT_REQUESTER: ORG_ROLE_PERMISSIONS.PROCUREMENT_REQUESTER,
  PROCUREMENT_APPROVER: ORG_ROLE_PERMISSIONS.PROCUREMENT_APPROVER,
  OPERATIONS_COORDINATOR: ORG_ROLE_PERMISSIONS.OPERATIONS_COORDINATOR,
  FINANCE_REVIEWER: ORG_ROLE_PERMISSIONS.FINANCE_REVIEWER,
  READ_ONLY_STAKEHOLDER: ORG_ROLE_PERMISSIONS.READ_ONLY_STAKEHOLDER,
};

export function permissionsForRoles(roles: Role[]): Set<Permission> {
  const set = new Set<Permission>();
  for (const role of roles) {
    for (const permission of ROLE_PERMISSIONS[role] ?? []) set.add(permission);
  }
  return set;
}

/**
 * Permissions contributed by organisation roles. Used by the auth pipeline to
 * grant *only the active organisation's* role permissions, so being a project
 * manager in one organisation never grants that capability in another.
 */
export function permissionsForOrgRoles(roles: Role[]): Set<Permission> {
  const set = new Set<Permission>();
  for (const role of roles) {
    if (!isOrganisationRole(role)) continue;
    for (const permission of ORG_ROLE_PERMISSIONS[role]) set.add(permission);
  }
  return set;
}

export function organisationRoleHasPermission(role: OrganisationRole, permission: Permission): boolean {
  return ORG_ROLE_PERMISSIONS[role].includes(permission);
}

export function roleHasPermission(role: Role, permission: Permission): boolean {
  return (ROLE_PERMISSIONS[role] ?? []).includes(permission);
}

/** Platform staff operate across tenants; everyone else is scoped to their orgs. */
export const PLATFORM_ROLES: Role[] = [
  "SUPER_ADMIN",
  "OPERATIONS_AGENT",
  "FINANCE_ADMIN",
  "COMPLIANCE_ADMIN",
];

export function isPlatformRole(role: Role): boolean {
  return PLATFORM_ROLES.includes(role);
}
