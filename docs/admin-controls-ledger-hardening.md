# Admin Controls, Ledger & Reconciliation Hardening

This is the master implementation note for the **admin-controls and financial-control
hardening phase**. It is an **additive** layer on top of the existing Groundline
platform: maker-checker approvals, an immutable audit trail, PII masking with
privileged reveal, an internal financial ledger, and a reconciliation console.

It does **not** claim to be a regulated escrow, a safeguarded client-money
account or a bank settlement account. The ledger and workflow records are
internal operational records only. Every ledger and reconciliation surface
carries this visible disclaimer:

> Groundline's internal ledger and workflow records do not constitute a regulated
> escrow, safeguarded client-money account, or bank settlement account.

Companion documents:

- [permission-matrix.md](./permission-matrix.md) — the server-side permission matrix.
- [audit-log-policy.md](./audit-log-policy.md) — the append-only audit policy.
- [pii-access-policy.md](./pii-access-policy.md) — masking + reveal/download rules.
- [ledger-and-reconciliation-model.md](./ledger-and-reconciliation-model.md) — accounts, posting rules, matching.
- [bank-demo-script.md](./bank-demo-script.md) — the walkthrough for a bank review.

## 1. What is implemented

| Area | Status | Where |
| --- | --- | --- |
| Maker-checker approval engine (initiate / approve / reject / cancel / expire) | Implemented, server-enforced | `apps/api/src/modules/approvals/` |
| Self-approval block (initiator ≠ approver) | Implemented, server-enforced | `modules/approvals/service.ts` |
| Idempotent approval decisions + side effects | Implemented | `ApprovalRequest.idempotencyKey` + executors |
| Immutable audit trail (append-only, no update/delete) | Implemented | `modules/audit/`, `AuditEvent` |
| PII masking utilities + masked-by-default responses | Implemented | `packages/shared/src/admin-controls.ts`, `apps/api/src/lib/pii.ts` |
| Privileged PII reveal/download with mandatory reason + audit | Implemented | `modules/audit/routes.ts` |
| Internal financial ledger (accounts, transactions, entries) | Implemented | `modules/ledger/`, `LedgerAccount`/`LedgerTransaction`/`LedgerEntry` |
| Documented double-entry posting rules | Implemented | `packages/shared/src/admin-controls.ts` (`POSTING_RULES`) |
| Reconciliation import, deterministic matching, resolution | Implemented | `modules/reconciliation/` |
| Deterministic suspicious-action rules | Implemented | `packages/shared/src/admin-controls.ts`, `modules/audit/service.ts` |
| Admin dashboard summary endpoint | Implemented | `GET /v1/admin/admin-controls` |
| Web console screens | Implemented | `apps/web/src/app/ops/{approvals,audit,finance/ledger,finance/reconciliation,finance/exceptions}` |

## 2. What is simulated in Presentation Mode

- **PII records** are the existing synthetic/demo users, documents and
  organisations. Masking works on them exactly as it would on production data.
- **PII download** returns a short-lived, clearly-labelled **simulated** URL
  (`simulated: true`, TTL 120s) because object storage is not wired up in this
  phase. The access is still audited.
- **Reconciliation** can be driven with built-in synthetic fixtures
  (`POST /v1/admin/reconciliation/import` with `mode: "synthetic"`), which are
  labelled `SYNTH-*` and stored with `synthetic: true`.
- Every screen that shows synthetic finance/KYC data carries a Presentation Mode
  banner. No real provider credentials or bank details are used anywhere.

## 3. What is not implemented (deliberately deferred)

See [§Production follow-ups](#8-production-follow-ups). In short: no real
authentication redesign, no AWS/S3 storage, no live KYC, no live payment/settlement
provider calls, no scheduled approval-expiry / suspicious-alert jobs, and the
ledger is populated on the new events it is wired to (see the limitations in
[ledger-and-reconciliation-model.md](./ledger-and-reconciliation-model.md)).

## 4. Repository inspection (impact map)

| Concern | Module / file |
| --- | --- |
| Backend composition | `apps/api/src/app.ts` (`buildApp`), plugin order: tracing → prisma → metrics → audit → flags → auth → error-tracking → errors → jobs → routes |
| Auth / RBAC helpers | `apps/api/src/plugins/auth.ts` (`app.requireAuth`, `app.requirePermission`, `app.loadAuthContext`) |
| Permission source of truth | `packages/shared/src/rbac.ts` (`PERMISSIONS`, `ROLE_PERMISSIONS`) |
| Audit plugin | `apps/api/src/plugins/audit.ts` (`app.audit.record`, `app.track.event`) |
| Existing escrow ledger (preserved, untouched) | `apps/api/src/lib/ledger.ts`, `EscrowLedgerEntry` |
| Payments / payouts / refunds | `apps/api/src/modules/payments/{routes,service}.ts` |
| Admin command centre | `apps/api/src/modules/admin/{routes,service}.ts` |
| Web API client | `apps/web/src/lib/api.ts` |
| Ops navigation | `apps/web/src/components/RoleCommandShell.tsx` |
| Presentation Mode | `apps/web/src/lib/mode.ts` (`isPresentationMode`), `PresentationModeBanner` |
| Shared table/badge | `apps/web/src/components/{ResponsiveLedgerTable,StatusBadge}.tsx` |
| Background jobs | `apps/api/src/lib/jobs/handlers.ts` |

The existing escrow ledger (`EscrowLedgerEntry`) is **left untouched**. The new
internal ledger is a second, additive lens that records the economic meaning of
the same events.

## 5. Database models & migration

One additive migration:

```
packages/db/prisma/migrations/20261208082103_add_admin_controls_ledger_recon
```

New models: `ApprovalRequest`, `ApprovalEvent`, `LedgerAccount`,
`LedgerTransaction`, `LedgerEntry`, `ReconciliationItem`,
`ReconciliationItemEvent`, `SuspiciousActionAlert`.

Extended model (nullable columns only, backward-compatible): `AuditEvent` gained
`actorRole`, `correlationId`, `metadataJson`, `outcome` (default `SUCCESS`),
`providerReference`, `resourceId`, `resourceType`, and `source` (default `API`).

New enums: `ApprovalStatus`, `LedgerTransactionStatus`, `LedgerAccountCategory`,
`ReconciliationSourceType`, `ReconciliationStatus`, `ReconciliationExceptionType`,
`AuditOutcome`, `AuditSource`. No existing column is dropped or rewritten; no old
migration is edited.

## 6. API endpoints added

All under `/v1/admin/*`, all permission-gated **server-side**, all cursor-paginated
where they list.

| Method | Path | Permission | Purpose |
| --- | --- | --- | --- |
| `GET` | `/v1/admin/admin-controls` | `report:read` + platform staff | Dashboard summary cards |
| `POST` | `/v1/admin/approvals` | `approval:initiate` | Raise an approval request |
| `GET` | `/v1/admin/approvals` | `approval:read` | Approval queue |
| `GET` | `/v1/admin/approvals/:id` | `approval:read` | Approval detail (snapshots masked unless `pii:reveal`) |
| `POST` | `/v1/admin/approvals/:id/approve` | `approval:approve` | Approve + execute side effect once |
| `POST` | `/v1/admin/approvals/:id/reject` | `approval:reject` | Reject (reason required) |
| `POST` | `/v1/admin/approvals/:id/cancel` | `approval:read` | Cancel (reason required) |
| `POST` | `/v1/admin/approvals/expire-stale` | `approval:approve` | Sweep expired requests |
| `GET` | `/v1/admin/audit-events` | `audit:read` | Search the trail (append-only) |
| `GET` | `/v1/admin/audit-events/:id` | `audit:read` | Audit event detail |
| `POST` | `/v1/admin/audit-events/export` | `audit:export` | Bounded export, itself audited |
| `GET` | `/v1/admin/alerts` | `audit:read` | Suspicious-action alerts |
| `POST` | `/v1/admin/alerts/evaluate` | `audit:read` | Run deterministic rules on demand |
| `POST` | `/v1/admin/alerts/:id/resolve` | `audit:read` | Resolve an alert (reason required) |
| `GET` | `/v1/admin/pii/:resourceType/:resourceId` | `audit:read` | Masked PII view |
| `GET` | `/v1/admin/pii/:resourceType/:resourceId/masked` | `audit:read` | Masked PII view (explicit) |
| `POST` | `/v1/admin/pii/:resourceType/:resourceId/reveal` | `pii:reveal` | Reveal (reason required, audited) |
| `POST` | `/v1/admin/pii/:resourceType/:resourceId/download` | `pii:download` | Simulated download (reason required, audited) |
| `GET` | `/v1/admin/ledger/accounts` | `ledger:read` | Chart of accounts + balances |
| `GET` | `/v1/admin/ledger/posting-rules` | `ledger:read` | Documented posting rules |
| `GET` | `/v1/admin/ledger/transactions` | `ledger:read` | Ledger transactions |
| `GET` | `/v1/admin/ledger/transactions/:id` | `ledger:read` | Transaction detail |
| `POST` | `/v1/admin/ledger/adjust` | `ledger:adjust` | Balanced manual correction |
| `POST` | `/v1/admin/ledger/transactions/:id/reverse` | `ledger:adjust` | Reverse a posted transaction |
| `GET` | `/v1/admin/reconciliation` | `reconciliation:view` | Reconciliation dashboard |
| `GET` | `/v1/admin/reconciliation/items` | `reconciliation:view` | Reconciliation items |
| `GET` | `/v1/admin/reconciliation/items/:id` | `reconciliation:view` | Item detail + history |
| `POST` | `/v1/admin/reconciliation/import` | `reconciliation:view` | Import records (or synthetic fixtures) |
| `POST` | `/v1/admin/reconciliation/items/:id/assign` | `reconciliation:view` | Assign an item |
| `POST` | `/v1/admin/reconciliation/items/:id/note` | `reconciliation:view` | Add an internal note |
| `POST` | `/v1/admin/reconciliation/items/:id/resolve` | `reconciliation:resolve` | Resolve (reason required) |
| `POST` | `/v1/admin/reconciliation/items/:id/waive` | `reconciliation:resolve` | Waive (reason required) |

## 7. Files changed / added

**API**

- `apps/api/src/modules/approvals/{routes,service}.ts` — maker-checker engine + queue.
- `apps/api/src/modules/audit/{routes,service}.ts` — extended with search, export, alerts, PII access.
- `apps/api/src/modules/ledger/{routes,service}.ts` — internal ledger.
- `apps/api/src/modules/reconciliation/{routes,service}.ts` — reconciliation.
- `apps/api/src/modules/admin/{routes,service}.ts` — `adminControlsSummary`.
- `apps/api/src/lib/pii.ts` — PII resource loader + masked view + simulated URL.
- `apps/api/src/app.ts` — registers the three new route modules.

**Shared**

- `packages/shared/src/admin-controls.ts` — pure policy (masking, approvals, ledger, reconciliation, alerts).
- `packages/shared/src/rbac.ts` — admin-control permissions added to roles.

**DB**

- `packages/db/prisma/schema.prisma` — eight new models; `AuditEvent` extension.
- `packages/db/prisma/migrations/20261208082103_add_admin_controls_ledger_recon/` — additive migration.

**Web**

- `apps/web/src/lib/api.ts` — typed client methods + `LEDGER_DISCLAIMER`.
- `apps/web/src/components/RoleCommandShell.tsx` — permission-scoped ops nav entries.
- `apps/web/src/app/ops/page.tsx` — admin-controls summary card + links.
- `apps/web/src/app/ops/approvals/page.tsx` — approval queue.
- `apps/web/src/app/ops/audit/page.tsx` — audit search, export, alerts.
- `apps/web/src/app/ops/finance/ledger/page.tsx` — ledger console.
- `apps/web/src/app/ops/finance/reconciliation/page.tsx` — reconciliation console.
- `apps/web/src/app/ops/finance/exceptions/page.tsx` — finance exceptions view.

**Tests**

- `apps/api/test/unit/admin-controls.test.ts` — policy unit tests.
- `apps/api/test/e2e/admin-controls.test.ts` — HTTP integration tests.

## 8. Production follow-ups

- Real authentication/session hardening (out of scope here).
- Object storage (AWS/S3) for real document download; replace the simulated URL.
- Live provider adapters for settlement/chargeback statement ingestion.
- Real KYC and real payment credentials.
- Scheduled jobs for approval expiry (`expireStaleApprovals`) and suspicious-action
  evaluation (`evaluateSuspiciousActions`) — currently on-demand via routes.
- Broaden automatic ledger posting to every existing payment/payout/refund event
  (see limitations in the ledger model doc).
- Database-level append-only enforcement (revoke UPDATE/DELETE on `audit_event`).
- Role-scoped approvers (e.g. only a manager may approve a high-risk action).
