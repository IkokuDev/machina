# Organisations & Multi-User Accounts

Groundline supports **application-level organisation accounts**: several users
from the same customer (or supplier) organisation work together on projects,
mine sites, requests, quotes, bookings, approvals, operations, finance and
reporting, while individual users and provider profiles keep working exactly as
before.

This is **not** enterprise SSO. There is no SAML, OIDC, SCIM, domain discovery or
external identity-provider provisioning; membership is a first-class application
record. The design is deliberately extensible so an enterprise IdP could be added
later without changing the ownership model.

Source of truth for the authorisation contract is
[`packages/shared/src/rbac.ts`](../../packages/shared/src/rbac.ts) and for the
lifecycle rules [`packages/shared/src/organisations.ts`](../../packages/shared/src/organisations.ts).
The HTTP surface is
[`apps/api/src/modules/organisations/`](../../apps/api/src/modules/organisations).

## 1. Identity concepts

The platform distinguishes clearly between:

| Concept | Model | Meaning |
| --- | --- | --- |
| Personal user identity | `User` | A phone-verified natural person. One identity, many relationships. |
| Customer organisation | `Organisation` (`type = CONTRACTOR`) | A customer that owns mining projects, sites, requests, quotes and bookings. |
| Supplier/provider organisation | `Organisation` (`type = SUPPLIER`) | A machine-owner / provider organisation. |
| Organisation membership | `OrgMembership` | A user's membership (status + primary role) in one organisation. |
| Organisation role assignment | `RoleAssignment` (`organisationId` set) | The org-scoped role the auth pipeline reads for permissions. |
| Platform role assignment | `RoleAssignment` (`organisationId = null`) | A platform role (e.g. `OPERATIONS_AGENT`). Never an organisation role. |
| Provider profile / machine-owner relation | `SupplierProfile`, `OperatorProfile`, … | Provider-side relationships that are independent of any customer organisation. |

A user may belong to **one or more** organisations and may simultaneously hold an
individual or provider profile. Not every user is an organisation administrator;
not every machine owner, operator, PDI technician or lowbed provider is a
customer-organisation member.

### Which account types need an organisation?

| Account type | Organisation membership |
| --- | --- |
| Customer / contractor working alone | Optional (individual flow remains first-class). |
| Customer / contractor working as a team | **Required** to share projects, sites, bookings and approvals. |
| Machine owner / supplier | Optional — the supplier profile is independent. |
| Operator | Optional — the operator profile is independent. |
| PDI technician | Optional. |
| Lowbed provider | Optional. |
| Platform operations / finance / compliance staff | **Never** — platform roles are separate from organisation roles. |

Nothing in the individual or provider flows requires an organisation, and provider
users are never trapped in the organisation onboarding flow.

## 2. Organisation roles

Eight organisation roles, kept strictly separate from platform roles:

`ORGANISATION_OWNER`, `PROJECT_MANAGER`, `SITE_MANAGER`,
`PROCUREMENT_REQUESTER`, `PROCUREMENT_APPROVER`, `OPERATIONS_COORDINATOR`,
`FINANCE_REVIEWER`, `READ_ONLY_STAKEHOLDER`.

A platform operations administrator is **not** represented as an organisation
owner — they act through platform permissions, not through a customer membership.

## 3. Permission matrix

Every organisation member holds the shared **reading set** `ORG_MEMBER_BASE`
(`org:read`, `user:read`, `member:read`, `project:read`, `site:read`,
`quote:read`, `booking:read`, `operations:read`, `report:read`, `mining:read`).
Each role then adds the capabilities it needs. Route handlers check
**permissions, never roles**.

| Permission | OWNER | PROJECT_MGR | SITE_MGR | PROC_REQ | PROC_APPROVER | OPS_COORD | FINANCE_REV | READ_ONLY |
| --- | :--: | :--: | :--: | :--: | :--: | :--: | :--: | :--: |
| *(base reading set)* | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `org:manage` | ✓ | – | – | – | – | – | – | – |
| `member:invite` | ✓ | – | – | – | – | – | – | – |
| `member:manage` | ✓ | – | – | – | – | – | – | – |
| `project:create` / `project:manage` | ✓ | ✓ | – | – | – | – | – | – |
| `site:create` | ✓ | ✓ | – | – | – | – | – | – |
| `site:manage` | ✓ | ✓ | ✓ | – | – | – | – | – |
| `request:create` | ✓ | ✓ | – | ✓ | – | – | – | – |
| `request:read` | ✓ | ✓ | – | ✓ | ✓ | – | – | – |
| `quote:create` | ✓ | ✓ | – | ✓ | – | – | – | – |
| `quote:approve` | ✓ | – | – | – | ✓ | – | – | – |
| `booking:create` | ✓ | ✓ | – | – | – | – | – | – |
| `booking:extend` | ✓ | ✓ | – | – | – | ✓ | – | – |
| `change_order:request` | ✓ | ✓ | – | – | – | ✓ | – | – |
| `change_order:approve` | ✓ | – | – | – | ✓ | – | – | – |
| `operations:record` | ✓ | ✓ | ✓ | – | – | ✓ | – | – |
| `finance:view` | ✓ | – | – | – | ✓ | – | ✓ | – |
| `finance:approve` | ✓ | – | – | – | – | – | – | – |
| `document:manage` | ✓ | ✓ | ✓ | – | – | – | – | – |
| `audit:read` | ✓ | – | – | – | – | – | ✓ | – |
| `mining:project` | ✓ | ✓ | – | ✓ | – | – | – | – |
| `mining:operate` | – | – | ✓ | – | – | ✓ | – | – |
| `mining:approve` | – | – | – | – | ✓ | – | – | – |

Deliberate separations (pinned by `apps/api/test/unit/organisations.test.ts`):

- Only `ORGANISATION_OWNER` holds `member:manage`. No role can grant itself a
  role — that is enforced in the service, not in this table.
- `quote:approve` / `change_order:approve` are held by approver roles but **not**
  by the requester roles, so maker-checker cannot be bypassed.
- `FINANCE_REVIEWER` can `finance:view` but holds **no** payout / release / ledger
  permission — viewing money is not moving it.
- `READ_ONLY_STAKEHOLDER` holds the reading set and nothing more.
- Provider roles (`MACHINE_OWNER`, `OPERATOR`, `LOWBED_PROVIDER`,
  `PDI_TECHNICIAN`) are **not** organisation roles and never appear in
  `ORG_ROLE_PERMISSIONS`.

See also [`docs/permission-matrix.md`](../permission-matrix.md) for the platform
side, which is kept separate.

## 4. Membership & invitation lifecycle

```
Owner creates organisation
  → owner invites a user            (invitation PENDING, opaque token; only its SHA-256 stored)
  → invitee authenticates           (existing secure OTP flow — never bypassed)
  → invitee accepts the invitation  (single-use, unexpired, unrevoked, correct user, org ACTIVE, valid role)
  → membership becomes ACTIVE       (org-scoped RoleAssignment minted)
  → member uses org-scoped permissions
  → owner changes role / suspends / removes member when needed
```

Status values:

| Model | Statuses |
| --- | --- |
| `Organisation.status` | `ACTIVE`, `SUSPENDED`, `ARCHIVED` |
| `OrgMembership.status` | `INVITED`, `ACTIVE`, `SUSPENDED`, `REMOVED`, `DECLINED` |
| `OrganisationInvitation.status` | `PENDING`, `ACCEPTED`, `DECLINED`, `REVOKED`, `EXPIRED` |

Invitations carry an opaque high-entropy token (256 random bits). **Only the
SHA-256 hash is stored** (`organisation_invitation.tokenHash`, unique index), the
raw token is returned exactly once for delivery, and it is never written to a list
response, an audit snapshot or a log. Revocation overwrites the hash so the old
token can no longer resolve. Acceptance can only ever grant one of the eight
organisation roles — never a platform role.

The terminal membership states are `REMOVED` and `DECLINED`; membership history is
retained for audit and financial reconciliation.

## 5. Signup, login and organisation switching

- A new user signs up through the existing phone-OTP flow, then may create an
  organisation from `/organisations` (the creator becomes the first
  `ORGANISATION_OWNER`).
- An existing user receives an invite link
  (`/organisations/invitations/<token>`), signs in, and accepts.
- A user in exactly one organisation enters that workspace directly.
- A multi-organisation user selects the active organisation with the worker
  switcher in the authenticated shell.
- A user with a provider profile but no organisation keeps using the individual
  flows.

**The active organisation is a server-side fact.** The session stores a *choice*
(`auth_session.activeOrganisationId`), but that choice is a convenience only:
on every authenticated request the API re-resolves the user's active membership
and permissions from `OrgMembership` / `RoleAssignment`. A client-supplied
organisation id can **never** widen access. Switching re-validates the
membership, recomputes permissions, and the web client reloads so no stale
organisation-scoped records remain on screen.

## 6. Tenant isolation

Every organisation-owned resource is scoped to the caller's active membership and
permission — projects, mine sites, construction and mining requests, quotes and
quote versions, bookings, change orders, shift logs, production, downtime,
operational events, documents, financial views, reports, notifications and audit
searches.

The enforced pattern is:

```
assertActiveOrganisationAccess(auth, organisationId)  // the caller's active org must match
requireOrgPermission(auth, "<permission>")            // the caller must hold the permission
// then, and only then, query scoped by organisationId
```

### Organisation permissions never reach the platform surface

The permission guard keeps two sets apart in the auth context
(`apps/api/src/plugins/auth.ts`):

- `platformPermissions` — everything the caller holds through **platform or
  self-service roles** (never an organisation role);
- `permissions` — the effective set for organisation-scoped routes: the platform
  set unioned with the **active** organisation's organisation roles.

Routes on the platform administrative surface (`/v1/admin/*`) are gated on
`platformPermissions`, so holding `audit:read` (or any other permission) *through
an organisation role* never opens the platform-wide audit trail, ledger,
reconciliation or approval console. Being an organisation owner is not, and can
never become, a platform-admin capability. This is pinned by
`apps/api/test/e2e/organisations.test.ts` ("an organisation role never satisfies
a platform administrative route").

A route never retrieves a record by id and returns it without an
organisation-scope check. `apps/api/src/lib/tenancy.ts` hosts the shared helpers
(`assertActiveOrganisationAccess`, `assertOrganisationAccess`,
`assertPermission`, `assertBookingAccess`, `assertSupplierAccess`,
`assertMachineAccess`); every organisation service call goes through them. The
frontend never performs filtering that the API does not also perform.

### Provider-owned records

A machine owner, operator, lowbed provider or PDI technician may read a record
only when they are assigned to the booking, their organisation is assigned to the
booking, they hold an explicit provider relationship, or their platform role
grants the access. Provider access never reveals unrelated customer projects or
financial records, and restricted mine-site details (access instructions,
emergency contacts, sensitive operational notes) require the appropriate role and
assignment.

## 7. Ownership map for existing records

| Model | Ownership | Notes |
| --- | --- | --- |
| `User` | User-owned | Personal identity; `defaultOrgId` is a convenience pointer. |
| `Organisation` | Platform-owned record, customer/supplier-typed | Record lives on the platform; semantics are the tenant's. |
| `OrgMembership` | Organisation-owned | Unique per `(organisationId, userId)`. |
| `SupplierProfile`, `OperatorProfile`, `TechnicianProfile`, `LowbedVehicle` | Provider-owned | Independent of any customer organisation. |
| `MiningProject` | Organisation-owned (`customerOrgId`) | Additive nullable column, indexed. |
| `MineSite` | Organisation-owned (`organisationId`) or via project | Additive nullable columns. |
| `QuoteSession` | Organisation-owned (`customerOrgId`) | Additive nullable column, indexed. |
| `Booking` | Organisation-owned (`customerOrgId`) | Additive nullable column, indexed. |
| `MiningChangeOrder`, shift logs, production, downtime, operational events | Organisation-owned transitively via the booking | No new column; scoped through `booking.customerOrgId`. |
| `Document` / assets | Owned by whichever entity they attach to | Access control unchanged; organisation scope added on top. |
| `AuditEvent` | Platform-owned, tagged with `organisationId` | Indexed by `(organisationId, createdAt)`. |
| Ledger entries | Platform-owned | **Not** re-scoped; reconciliation semantics preserved. |

### Legacy-record migration strategy

The migration is **additive and non-destructive**:

- `Booking.customerOrgId` and `QuoteSession.customerOrgId` and
  `MineSite.organisationId` are **nullable**. No existing row is force-assigned.
- `User.defaultOrgId` remains a nullable convenience pointer.
- Existing customer records with no organisation simply stay user-owned; a
  customer can attach them by creating an organisation and re-owning new work.
- `Organisation`, `OrgMembership` and `RoleAssignment` predate this migration;
  the migration *extends* them (adds `role`, timestamps, statuses) rather than
  duplicating them.
- No real user is silently assigned to an organisation. Synthetic demo records
  are created by the seed only, and are clearly named.

`organisationId` is deliberately **not** made non-nullable on any large existing
table, because there is no safe universal backfill for records created before
organisations existed.

## 8. Synthetic seed data

`packages/db/prisma/seed.ts` → `seedOrganisationWorkspace(...)` (idempotent) adds,
on top of the existing demo personas:

- one synthetic customer organisation (`org_contractor_demo`);
- its owner (the demo customer persona) and at least two further members with
  different roles (`FINANCE_REVIEWER`, `READ_ONLY_STAKEHOLDER`);
- one pending invitation (token hash seeded, no raw token retained);
- one mining project (`mining_project_demo`), one mine site (`mine_site_demo`),
  and one inert quote awaiting approval (`quote_org_demo_01`);
- the demo supplier organisation (`org_supplier_demo`) for cross-tenant tests.

All seed records are clearly labelled synthetic and are only created in demo /
local seeds (`SEED_DEMO_PERSONAS`), never for real production users. The seed does
not create a live booking that consumes shared resources unless the explicit demo
opt-in flag is set.

## 9. API surface

Organisation lifecycle

```
POST   /v1/organisations                          create (feature-flagged)
GET    /v1/organisations                          my organisations
GET    /v1/organisations/:id
PATCH  /v1/organisations/:id
POST   /v1/organisations/:id/archive
```

Active organisation

```
GET    /v1/me/organisations
GET    /v1/me/active-organisation
POST   /v1/me/organisations/:id/switch
```

Members & invitations

```
GET    /v1/organisations/:id/members
POST   /v1/organisations/:id/invitations          (feature-flagged)
GET    /v1/organisations/:id/invitations
POST   /v1/organisations/:id/invitations/:invitationId/resend
POST   /v1/organisations/:id/invitations/:invitationId/revoke
POST   /v1/invitations/:token/accept
POST   /v1/organisations/:id/members/:memberId/role
POST   /v1/organisations/:id/members/:memberId/suspend
POST   /v1/organisations/:id/members/:memberId/remove
```

Workspace resources

```
GET    /v1/organisations/:id/overview
GET    /v1/organisations/:id/projects
GET    /v1/organisations/:id/sites
GET    /v1/organisations/:id/quotes
GET    /v1/organisations/:id/bookings
GET    /v1/organisations/:id/change-orders
GET    /v1/organisations/:id/audit-events
```

All routes use the existing versioning, colon-style permission names, `parseOrThrow`
validation (422 `validationError`), cursor pagination (bounded to 100) and the
shared error envelope. Raw invitation tokens are **never** returned in list
responses. Every route enforces authentication, membership status, organisation
permission, record ownership/assignment, input validation, bounded pagination and
audit logging for mutations.

## 10. Frontend

| Route | Purpose |
| --- | --- |
| `/organisations` | Organisation hub: list memberships, create an organisation, switch & open. |
| `/organisations/[id]` | Workspace: overview counts, projects, sites, quotes, bookings, change orders, audit. |
| `/organisations/[id]/members` | Members & invitations: invite, resend, revoke, change role, suspend, remove. |
| `/organisations/[id]/settings` | Organisation profile edit and archive. |
| `/organisations/invitations/[token]` | Invitation acceptance (sign-in first). |

The authenticated shell (`RoleCommandShell`) shows the **organisation switcher**
and an Organisation nav item whenever the user has a membership. The UI never
presents an action the current role cannot use, and shows explicit
loading / empty / error / permission-denied / archived states. It is a
convenience only — the API remains the authority.

## 11. Maker-checker

Organisation approvals reuse the **existing** admin-controls approval foundation
(no second approval system). For a quote, a booking confirmation, a mining change
order, a material-scope or price change, a refund, or a completion approval:

- one user initiates;
- a **different** authorised user approves;
- the initiator can never approve their own action;
- both users, timestamps, reasons, before/after values and provider references are
  recorded on the audit trail.

## 12. Feature flag & rollout

The `org.workspaces` flag gates organisation **creation** and **invitation
issuing** (`POST /v1/organisations`, `POST /v1/organisations/:id/invitations`).
The API enforces it server-side (`app.flags.isEnabled`); frontend hiding is not
sufficient. Reading historical organisation-owned records is not gated, so
disabling the flag closes new signups without hiding existing data.

| Environment | `org.workspaces` default |
| --- | --- |
| local | **on** (declared in `FLAG_REGISTRY`, enabled by the seed) |
| presentation | on — synthetic data only |
| production | controlled via the flag registry / admin console; ships **off-by-default** for new creation until explicitly enabled |

No new required environment variable is introduced. The invitation link uses the
existing `WEB_PUBLIC_URL`.

## 13. Deployment boundary (Vercel / API / database)

This repository is a monorepo; the Vercel project hosts **the web app**
(`apps/web`). Pushing organisation frontend changes to `main` updates the Vercel
web deployment **only**:

- Pushing frontend changes alone does **not** deploy the Fastify API.
- API organisation routes require the matching API deployment.
- Organisation database migrations require the matching database migration
  (`pnpm db:migrate:deploy`).
- Seed data must be applied separately to the intended environment.
- `NEXT_PUBLIC_API_URL` must point to an API version that supports the frontend
  organisation features.

Consequently the frontend must not pretend organisation controls work against an
older API: a capability check (via the authenticated organisation endpoints
returning 404) surfaces a clear "not available" state rather than a broken action.
Database URLs, invitation secrets, JWT secrets, payment credentials and
notification credentials never appear in GitHub or frontend environment
variables.

## 14. Local runbook

```bash
# 1. Install
pnpm install

# 2. Apply migrations to the embedded local database (never `db push`)
pnpm db:migrate:deploy

# 3. Seed (idempotent; includes the synthetic organisation workspace)
pnpm db:seed

# 4. Run the API (http://localhost:4000) and web (http://localhost:3000)
pnpm dev            # or the two filtered dev scripts used by the team

# 5. Verification
pnpm db:migrate:status
pnpm verify
pnpm smoke

# Organisation tests
pnpm --filter @abuja/api typecheck:test
pnpm --filter @abuja/api exec node --import tsx --test test/unit/organisations.test.ts
pnpm --filter @abuja/api exec node --import tsx --test --test-concurrency=1 test/e2e/organisations.test.ts
```

## 15. Presentation limitations & production configuration still required

- The organisation system is **application-level membership**, not enterprise
  SSO. SAML/OIDC/SCIM/domain discovery are intentionally deferred.
- In presentation / local modes, invitations use the console notification adapter;
  the invite link is displayed on the members page for delivery. No real email,
  SMS or WhatsApp is sent unless production providers are configured.
- Before production customer use, the following must be configured: a live
  notification provider for invitation email, `WEB_PUBLIC_URL` pointing at the
  real web origin, `NEXT_PUBLIC_API_URL` pointing at the deployed API that
  includes the organisation routes, and the database migration applied to the
  managed production database.
- Organisation finance views are scoped by role; a role without `finance:view`
  never receives financial data (the API returns `finance.visible: false`).
