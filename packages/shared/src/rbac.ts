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
] as const;

export type Role = (typeof ROLES)[number];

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
};

export function permissionsForRoles(roles: Role[]): Set<Permission> {
  const set = new Set<Permission>();
  for (const role of roles) {
    for (const permission of ROLE_PERMISSIONS[role] ?? []) set.add(permission);
  }
  return set;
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
