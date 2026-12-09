# Permission Matrix

Server-side authorisation for the admin-controls & finance-control layer. The
source of truth is [`packages/shared/src/rbac.ts`](../packages/shared/src/rbac.ts);
routes reference **permissions**, never roles. Enforcement happens on the server
via `app.requirePermission(...)` in
[`apps/api/src/plugins/auth.ts`](../apps/api/src/plugins/auth.ts) — hiding a menu
item is a convenience, not a boundary.

## Convention

The prompt names controls in dotted form (`admin.approval.approve`). The
repository uses **colon-style** permissions (`approval:approve`), so the new
permissions follow that convention. The mapping below is the bridge.

| Prompt name | Repository permission |
| --- | --- |
| `admin.approval.view` | `approval:read` |
| `admin.approval.initiate` | `approval:initiate` |
| `admin.approval.approve` | `approval:approve` |
| `admin.approval.reject` | `approval:reject` |
| `admin.audit.view` | `audit:read` |
| `admin.audit.export` | `audit:export` |
| `admin.pii.reveal` | `pii:reveal` |
| `admin.pii.download` | `pii:download` |
| `admin.ledger.view` | `ledger:read` |
| `admin.ledger.adjust` | `ledger:adjust` |
| `admin.reconciliation.view` | `reconciliation:view` |
| `admin.reconciliation.resolve` | `reconciliation:resolve` |
| `admin.configuration.change` | `config:manage` |
| `admin.user.suspend` | `user:suspend` |
| `admin.user.reinstate` | `user:reinstate` |
| `admin.kyc.approve` | `kyc:approve` |
| `admin.payout.initiate` | `payout:initiate` |
| `admin.payout.approve` | `payout:approve` |
| `admin.refund.initiate` | `refund:initiate` |
| `admin.refund.approve` | `refund:approve` |
| `admin.supplier.approve` | `supplier:verify` |
| `admin.booking.override` | `override:execute` |

Some actions reuse permissions that already existed (`config:manage`,
`supplier:verify`, `override:execute`, `payout:approve`, `refund:approve`); the
rest were added alongside the existing table. `SUPER_ADMIN` holds every
permission via `ALL_PERMISSIONS`.

## Role → permission (admin-control subset)

| Permission | SUPER_ADMIN | OPERATIONS_AGENT | FINANCE_ADMIN | COMPLIANCE_ADMIN |
| --- | :--: | :--: | :--: | :--: |
| `approval:read` | ✓ | ✓ | ✓ | ✓ |
| `approval:initiate` | ✓ | ✓ | ✓ | ✓ |
| `approval:approve` | ✓ | ✓ | ✓ | ✓ |
| `approval:reject` | ✓ | ✓ | ✓ | ✓ |
| `audit:read` | ✓ | ✓ | ✓ | ✓ |
| `audit:export` | ✓ | – | ✓ | ✓ |
| `pii:reveal` | ✓ | ✓ | ✓ | ✓ |
| `pii:download` | ✓ | – | – | ✓ |
| `ledger:read` | ✓ | – | ✓ | – |
| `ledger:adjust` | ✓ | – | ✓ | – |
| `reconciliation:view` | ✓ | ✓ | ✓ | ✓ |
| `reconciliation:resolve` | ✓ | – | ✓ | – |
| `kyc:approve` | ✓ | – | – | ✓ |
| `payout:initiate` | ✓ | – | ✓ | – |
| `payout:approve` | ✓ | – | ✓ | – |
| `refund:initiate` | ✓ | – | ✓ | – |
| `refund:approve` | ✓ | – | ✓ | – |
| `user:suspend` | ✓ | ✓ | – | – |
| `user:reinstate` | ✓ | ✓ | – | – |
| `config:manage` | ✓ | – | – | – |
| `supplier:verify` | ✓ | ✓ | – | ✓ |
| `override:execute` | ✓ | ✓ | – | – |

Non-platform roles (`CUSTOMER`, `COMPANY_ADMIN`, `MACHINE_OWNER`, `OPERATOR`,
`LOWBED_PROVIDER`, `PDI_TECHNICIAN`) hold **none** of the admin-control
permissions above.

## Maker-checker separation

The action registry in
[`packages/shared/src/admin-controls.ts`](../packages/shared/src/admin-controls.ts)
declares, per action, the permission to **initiate** and the (usually different)
permission to **decide**. The permission matrix — not the action name — decides
who may do what.

| Action type | Initiate | Decide | Risk |
| --- | --- | --- | --- |
| `payout.release` | `payout:initiate` | `payout:approve` | high |
| `refund.process` | `refund:initiate` | `refund:approve` | high |
| `kyc.approve` | `kyc:approve` | `kyc:approve` | high |
| `supplier.approve` | `supplier:verify` | `supplier:verify` | medium |
| `config.change` | `config:manage` | `config:manage` | medium |
| `booking.change` | `booking:manage` | `override:execute` | high |
| `user.suspend` | `user:suspend` | `user:reinstate` | medium |
| `user.reinstate` | `user:reinstate` | `user:suspend` | medium |
| `ledger.adjust` | `ledger:adjust` | `ledger:adjust` | high |

Independently of permissions, **the initiator of a request may never decide it**
(`isSelfApproval`), enforced in the service before any state change.

## What the tests prove

`apps/api/test/e2e/admin-controls.test.ts`:

- unauthenticated callers receive **401**, under-privileged callers receive
  **403** — the check is on the server, not the client;
- the admin-controls summary responds only to platform staff;
- self-approval is impossible and is recorded as `approval.self_approval_blocked`;
- every sensitive action executes **exactly once** after a second-user approval.

`apps/api/test/unit/admin-controls.test.ts` pins that each action maps to a known
permission and that the approval state machine is terminal once decided.

## Organisation roles (multi-user accounts)

Organisation roles are a **separate** axis from the platform roles above. They are
never members of `PLATFORM_ROLES`, are not granted any admin-control permission,
and a platform operations administrator is never represented as an organisation
owner. Their permission table lives in `ORG_ROLE_PERMISSIONS`
([`packages/shared/src/rbac.ts`](../packages/shared/src/rbac.ts)) and the auth
pipeline grants only the **active** organisation's role permissions, so a role in
one tenant never leaks into another.

The full role → permission matrix, the deliberate maker-checker separations, and
the tenant-isolation rules are documented in
[`docs/operations/organisations.md`](operations/organisations.md). The matrix is
pinned by `apps/api/test/unit/organisations.test.ts` and exercised end-to-end by
`apps/api/test/e2e/organisations.test.ts`.
