# Admin Command Centre

Workstream D. The founder-operable control surface: the ops team runs the
business from one console without engineering support. The design rule is
**exception-first** — the home screen answers *"what needs a human right now?"*
before it shows any totals.

## Principles

- **Derived, never cached.** Every figure is computed on read from the
  transactional tables (bookings, milestones, PDI, incidents, disputes, payouts,
  refunds, jobs, compliance). Nothing is estimated or stored separately, so every
  number is traceable to the rows behind it and each exception links straight to
  the row an operator must act on.
- **No new tables.** Workstream D adds an aggregation layer over existing data;
  it introduces no schema, so it cannot drift from the source of truth.
- **Permission-scoped reads.** An exception kind is only surfaced to a caller who
  holds the permission required to act on it. A finance operator never sees
  supply-compliance rows and vice-versa.
- **Platform-staff only.** These endpoints expose cross-tenant data, so they are
  gated on `isPlatformStaff`, not merely on a permission. A tenant
  `COMPANY_ADMIN` holds `report:read`, which is *not* sufficient here — it must
  also be a platform role (`SUPER_ADMIN`, `OPERATIONS_AGENT`, `FINANCE_ADMIN`,
  `COMPLIANCE_ADMIN`).

## Exception kinds

Defined in [service.ts](file:///home/Sarugami/Documents/ProjectX/apps/api/src/modules/admin/service.ts).
Ranked critical → warning → info, then oldest-first.

| Kind | Severity | Permission | Resolves at |
| --- | --- | --- | --- |
| `dispute_open` | critical | `dispute:manage` | booking (`/ops?booking=…`) |
| `incident_open` | critical | `dispatch:update` | booking |
| `milestone_overdue` | critical | `dispatch:update` | booking |
| `job_dead_letter` | critical | `job:read` | `/ops/jobs` |
| `confirmation_pending` | warning | `booking:manage` | booking |
| `pdi_pending` | warning | `pdi:assign` | booking |
| `payout_pending` | warning | `payout:read` | `/ops/finance` |
| `refund_pending` | warning | `refund:manage` | `/ops/finance` |
| `supplier_pending` | warning | `supplier:verify` | `/ops/compliance` |
| `document_pending` | warning | `supplier:verify` | `/ops/compliance` |
| `document_expiring` | warning | `supplier:verify` | `/ops/compliance` |

The `document_expiring` kind is derived on read from the same source the
`document-expiry` sweep uses (`ComplianceDocument.expiresAt` and
`OperatorCredential.expiresAt`), so the queue and the sweep always agree. Each row
names the document and owner and carries only the warning window and expiry date —
never the document number or contents. Warning windows default to 30/14/7 days
(`DOCUMENT_EXPIRY_WARN_DAYS_30/14/7`).

## API surface

`apps/api/src/modules/admin/routes.ts` — all routes require a platform role plus
the listed permission.

| Method | Path | Permission | Returns |
| --- | --- | --- | --- |
| `GET` | `/v1/admin/overview` | `report:read` | exception counts per kind + severity totals |
| `GET` | `/v1/admin/exceptions` | `report:read` | unified queue (`?kind=`, `?limit=1..100`, default 25) |
| `GET` | `/v1/admin/finance` | `payment:read` | escrow position, payouts/refunds awaiting a decision, reconciliation |
| `GET` | `/v1/admin/compliance` | `supplier:verify` | supplier verification + document review queues |
| `GET` | `/v1/admin/config` | `config:read` | territories, service areas, corridors, distance zones, operating hours, active policy rules |

Every response is passed through `jsonSafe()` so BigInt money is serialised as
strings; the web client formats it with `Intl.NumberFormat`.

## Web console

| Page | Purpose |
| --- | --- |
| [app/ops/page.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/ops/page.tsx) | Command centre home — severity pills, exception queue, booking workspace (confirmations, dispatch chain, PDI, payouts) |
| [app/ops/finance/page.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/ops/finance/page.tsx) | Escrow position, Release payout, Process refund, reconciliation discrepancies |
| [app/ops/compliance/page.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/ops/compliance/page.tsx) | Verify/Reject suppliers, Approve/Reject documents |
| [app/ops/config/page.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/ops/config/page.tsx) | Read-only expansion-as-data view (territories + policy) |
| [app/ops/jobs/page.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/ops/jobs/page.tsx) | Background job monitor (Workstream B) |

The home page deep-links with `?booking=<id>`; exception rows whose `bookingId`
is set open the booking workspace in place, others `router.push(row.href)` to the
relevant workstation. A `403` renders an access message (platform staff only);
only a `401` clears tokens and returns to `/login`.

## Actions taken here

The workstations reuse the existing transactional endpoints — they do not add new
mutation paths, so all audit/idempotency guarantees already attached to those
endpoints still apply:

- Release a payout → `POST /v1/payouts/:id/release`.
- Process a refund → `POST /v1/refunds/:id/process`.
- Verify/reject a supplier → supply module (`decision`: VERIFIED/REJECTED/SUSPENDED).
- Approve/reject a document → supply module (`status`: APPROVED/REJECTED/EXPIRED).

## Testing

`apps/api/test/e2e/happy-path.test.ts`:

- overview + queue are permission-scoped and every item carries
  `kind`/`href`/`severity`;
- the finance workstation reports escrow, payouts and reconciliation;
- the compliance workstation lists supply + document queues, and `/v1/admin/config`
  returns the seeded city;
- a caller without the permission (a tenant company-admin) is refused with `403`.

```bash
pnpm --filter @abuja/api test:e2e
pnpm typecheck
```

## Migration & rollback

None — Workstream D is read-only aggregation over existing tables, so there is no
schema migration and no data to roll back. Removing the routes and web pages
leaves the underlying transactional flows untouched.

## Gaps (tracked)

- Dual-control / approval-threshold enforcement for large refunds and manual
  releases (Workstream F).
- In-place dispute case management and breakdown monitoring views (currently
  surfaced as exceptions routing to the booking; deeper tooling is Workstream F/K).
- Metrics + alerting on the exception counts (Workstream H).
