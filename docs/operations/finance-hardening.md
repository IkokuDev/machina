# Finance Hardening

> See also: [financial-control-centre.md](file:///home/Sarugami/Documents/ProjectX/docs/operations/financial-control-centre.md)
> — the pricing engine, immutable snapshots, booking profitability, cost
> allocation and the admin financial control centre (audit-remediation Phase A).

Workstream F. The controls that stop money moving on a single person's word and
that prove the internal ledger still agrees with what the provider settled. Three
parts: **dual control** on large releases, **amount bounds** on settled payments,
and a **reconciliation engine** over the ledger.

## Principles

- **Additive only.** The schema change is two nullable columns; existing
  `PENDING`/`APPROVED` rows keep a `NULL` requester and simply require an
  approval on their next release/process attempt.
- **Threshold-gated.** Below-threshold actions stay single-control, so the
  day-to-day flow is unchanged. Only amounts at or above the threshold escalate.
- **Same-person never approves.** The requester and the approver must be
  different users; this is enforced, not merely discouraged.
- **Ledger is the source of truth.** Reconciliation compares the provider-facing
  records against posted ledger entries — it does not trust a running balance
  alone.

## Dual control

A payout release or refund at or above `FINANCE_APPROVAL_THRESHOLD_MINOR`
(default `50_000_000` kobo = ₦500,000) must be approved by a **different** user
before it can be executed.

1. The first person to attempt the release records themselves as the requester
   (`requestedById`) and the action is refused with `409` until a second user
   signs off.
2. A different finance user calls the approve endpoint; this stamps
   `approvedById`/`approvedAt` and sets the status to `APPROVED`.
3. The release/process now succeeds. `approvedById !== requestedById` is
   enforced; a self-approval is refused with `403`.

Implemented in
[payments/service.ts](file:///home/Sarugami/Documents/ProjectX/apps/api/src/modules/payments/service.ts)
(`releasePayout`, `approvePayout`, `createRefund`, `approveRefund`,
`processRefund`), reading the threshold via `financeApprovalThresholdMinor()`.

## Release state guard

Dual control decides *who* may release. A separate guard decides *whether* the
booking is in a state that permits release at all. It runs on the server before
any money moves, so the finance web UI is never the only thing standing between
escrow and an unsafe release.

The single explicit rule, in
[payout-policy.ts](file:///home/Sarugami/Documents/ProjectX/apps/api/src/lib/payout-policy.ts)
(pure, unit-tested, reused by the finance workstation):

> A payout is releasable only when its booking is dispatch-ready or complete, its
> required pre-delivery inspection has passed or been waived, and there is **no**
> open breakdown incident, open dispute or unresolved reconciliation finding on
> that booking.

`loadPayoutReleaseState(app, bookingId)` gathers those facts and
`releasePayout` refuses with `409` when the state is not releasable. Every refusal
carries a **stable code** in `error.details.code`:

| Code | Raised when |
| --- | --- |
| `PAYOUT_BOOKING_MISSING` | The payout's booking no longer exists |
| `PAYOUT_BOOKING_CLOSED` | The booking is `CANCELLED` or `REFUNDED` |
| `PAYOUT_BOOKING_NOT_DISPATCH_READY` | The booking is not yet dispatch-ready or complete |
| `PAYOUT_PDI_PENDING` | A required inspection has not passed or been waived |
| `PAYOUT_PDI_FAILED` | A required inspection failed |
| `PAYOUT_INCIDENT_OPEN` | An open/investigating breakdown incident exists |
| `PAYOUT_DISPUTE_OPEN` | An open/under-review/escalated dispute exists |
| `PAYOUT_RECONCILIATION_FLAGGED` | Reconciliation reports an unresolved finding for the booking |

Order of evaluation: **closed → not-dispatch-ready → PDI → incident → dispute →
reconciliation**. The codes are stable identifiers — never rename one in place,
add a new one.

The finance workstation (`GET /v1/admin/finance`) reports, for every payout
awaiting release, `releasable`, `releaseBlockCode` and `releaseBlockReason`, so an
operator sees exactly why a payout is held before they act. Releasing a payout
that is already `PAID` is idempotent (the row is returned unchanged, no second
audit event). Every successful release writes an append-only `payout.released`
audit event recording the amount and the releasing user.

## Amount bounds

`applyPaymentSuccess` (the settle path shared by webhook and verify) now bounds
the settled amount against the amount due:

- **Underpayment** (settled `<` due) is always rejected.
- **Overpayment** beyond `PAYMENT_AMOUNT_TOLERANCE_MINOR` (default `0`) is
  rejected.
- An amount of `0` is treated as "unknown" so providers that omit the amount on
  verify/webhook still settle.

## Reconciliation engine

`reconciliationFindings(app)` in
[reporting/service.ts](file:///home/Sarugami/Documents/ProjectX/apps/api/src/modules/reporting/service.ts)
compares the ledger against the records that must be backed by it and reports
every booking where they disagree. This catches a missing or duplicated posting
that a plain negative-balance check would miss.

| Kind | Severity | Meaning |
| --- | --- | --- |
| `negative_escrow` | critical | More was released than was ever held for the booking |
| `held_payment_without_ledger` | critical | A provider settled a payment with no posted customer charge |
| `payout_without_ledger` | critical | Payouts marked `PAID` exceed the posted payout debits |
| `refund_without_ledger` | critical | Refunds marked `PAID` exceed the posted refund debits |

Surfaced two ways:

- **Admin command centre** — a new `reconciliation_flag` exception kind (critical,
  permission `ledger:read`, resolves at `/ops/finance`), and the finance
  workstation response carries `reconciliation.findings`.
- **Recurring job** — `reconcile.ledger` (every 15 minutes, registry in
  [jobs/handlers.ts](file:///home/Sarugami/Documents/ProjectX/apps/api/src/lib/jobs/handlers.ts));
  when findings exist it records a `finance.reconciliation_discrepancy` audit
  event.

## RBAC

Two permissions added in
[rbac.ts](file:///home/Sarugami/Documents/ProjectX/packages/shared/src/rbac.ts):

- `payout:approve` — second-approver sign-off for a payout.
- `refund:approve` — second-approver sign-off for a refund.

Both are held by `FINANCE_ADMIN` (and `SUPER_ADMIN` via `ALL_PERMISSIONS`).

## API surface

| Method | Path | Permission | Purpose |
| --- | --- | --- | --- |
| `POST` | `/v1/payouts/:id/release` | `payout:release` | Release a payout (records the requester; refused while unapproved above threshold) |
| `POST` | `/v1/payouts/:id/approve` | `payout:approve` | Second-approver sign-off for a payout |
| `POST` | `/v1/refunds/:id/approve` | `refund:approve` | Second-approver sign-off for a refund |
| `GET` | `/v1/admin/finance` | `payment:read` | Escrow, pending payouts/refunds, `reconciliation.findings` |

## Web console

[app/ops/finance/page.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/ops/finance/page.tsx)
gains an **Approve** button beside **Release** (payouts) and **Process**
(refunds), and a **Ledger discrepancies** section listing
`reconciliation.findings`.

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `FINANCE_APPROVAL_THRESHOLD_MINOR` | `50000000` | At/above this amount (minor units) a second approver is required |
| `PAYMENT_AMOUNT_TOLERANCE_MINOR` | `0` | Allowed overpayment beyond the amount due before a settled payment is rejected |

## Testing

`apps/api/test/e2e/happy-path.test.ts`:

- the settlement loop releases an above-threshold payout only after a *different*
  user approves it;
- a payout at the threshold is refused (`409`) until approved, a self-approval is
  refused (`403`), and the release succeeds once a second user signs off;
- reconciliation flags a `PAID` payout with no ledger debit, and the finding is
  exposed on the finance workstation.

`apps/api/test/e2e/payout-release-guards.test.ts` drives every blocking state over
the real HTTP routes and asserts the exact `error.details.code`:

- a pending booking (`PAYOUT_BOOKING_NOT_DISPATCH_READY`) and a pending inspection
  (`PAYOUT_PDI_PENDING`) are each refused;
- a failed inspection is refused (`PAYOUT_PDI_FAILED`) even when the booking is
  forced dispatch-ready (defence in depth);
- an open incident (`PAYOUT_INCIDENT_OPEN`) and an open dispute
  (`PAYOUT_DISPUTE_OPEN`) are refused, and the release succeeds once resolved;
- a reconciliation finding (`PAYOUT_RECONCILIATION_FLAGGED`) is refused;
- a cancelled booking (`PAYOUT_BOOKING_CLOSED`) is refused, a successful release
  writes exactly one `payout.released` audit event, and a repeat release is
  idempotent;
- the finance workstation exposes `releasable` / `releaseBlockCode`; and a caller
  without `payout:release` is refused (`403`).

The seed gains a second platform finance user (`+2348000000012`, role
`FINANCE_ADMIN`) so dual control can be exercised end-to-end.

```bash
pnpm generate
pnpm db:migrate
pnpm --filter @abuja/api test
pnpm typecheck
pnpm build
```

## Migration & rollback

Migration `20261201130000_add_finance_dual_control` adds nullable
`requestedById` columns to `payout` and `refund`. Rollback drops the two columns;
no other data is touched. Existing rows are treated as not-yet-requested and the
threshold gate applies on their next release/process attempt.

The **release state guard** is pure code with no schema change: to disable it,
revert `loadPayoutReleaseState`/the guard call in `releasePayout` (and the
workstation's `releasable` fields); the dual-control threshold gate is independent
and keeps working. No migration is needed in either direction.

## Gaps (tracked)

- Maker–checker is per-amount, not per-role: any second finance user may approve.
  Role-scoped approvers (e.g. only a manager) is a later refinement.
- Reconciliation is pull-based (job + console); alerting on a rising finding
  count is Workstream H.
- Provider-side settlement reports (fetched statement vs. ledger) are not yet
  ingested — reconciliation is ledger-internal plus intent/payout/refund status.
