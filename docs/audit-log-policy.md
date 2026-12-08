# Audit Log Policy

The audit trail is the record of *who did what, to which resource, with what
outcome*. It is **append-only** by construction and by API surface.

## Goals

- Every sensitive read and write leaves a durable, searchable record.
- Records cannot be rewritten or deleted through the application.
- Access to PII and exports of the trail are themselves audited.
- No secret/PII leak into the stored record.

## Storage

Model: `AuditEvent` in
[`packages/db/prisma/schema.prisma`](../packages/db/prisma/schema.prisma),
populated exclusively through the audit plugin
[`apps/api/src/plugins/audit.ts`](../apps/api/src/plugins/audit.ts)
(`app.audit.record(...)`). The plugin never throws into the request path — a
failed audit write is logged, not surfaced as a request failure.

Fields:

| Field | Meaning |
| --- | --- |
| `id`, `createdAt` | Identity and time |
| `actorUserId`, `actorRole` | Who acted (nullable for system/provider events) |
| `action` | The event name (catalogue below) |
| `resourceType`, `resourceId` | The subject (mirrors the canonical `entityType`/`entityId`) |
| `outcome` | `SUCCESS` \| `FAILURE` \| `DENIED` \| `PENDING` |
| `reason` | Human reason where one is required |
| `beforeJson`, `afterJson` | Redacted snapshots |
| `metadataJson` | Redacted contextual detail |
| `providerReference` | External reference where present |
| `correlationId`, `requestId` | Traceability |
| `ip`, `userAgent` | Client context |
| `source` / `sourceChannel` | `ADMIN_UI` \| `API` \| `JOB` \| `WEBHOOK` \| `SYSTEM` |

## Immutability

- There is **no** update or delete route for audit events.
- No Prisma update/delete service exists for `AuditEvent`; the only writer is the
  append-only `record(...)`.
- Search is bounded (cursor pagination) over indexed filters.
- An **export is itself audited** (`audit.exported`), and is capped at 2 000 rows.
- `eventType`/`entityType` legacy columns remain for backward compatibility.

Retention: records are retained indefinitely in this phase; a formal retention
and archival schedule is a production follow-up.

## Redaction

Before storage, snapshots are passed through `jsonSafe(...)` and the logger
redacts secrets globally (`authorization`, `cookie`, `*.password`, `*.token`,
`*.secret`, `*.dataBase64`). Passwords, access/refresh tokens, payment secrets,
full card data and unbounded KYC document content are never written.

## Audit-event catalogue

**Approvals**

| Action | Outcome | Raised when |
| --- | --- | --- |
| `approval.initiated` | SUCCESS | A maker raises a request |
| `approval.initiate_denied` | DENIED | Initiator lacks the initiate permission |
| `approval.approved` | SUCCESS | A second user approves |
| `approval.rejected` | SUCCESS | A second user rejects (reason required) |
| `approval.cancelled` | SUCCESS | A request is cancelled |
| `approval.expired` | SUCCESS | A request passes its expiry |
| `approval.decision_denied` | DENIED | Decider lacks the decide permission |
| `approval.self_approval_blocked` | DENIED | Initiator tried to decide their own request |
| `approval.executed` | SUCCESS | The approved side effect ran once |
| `approval.execution_failed` | FAILURE | The side effect failed |

**Money movement (existing events, preserved)**

`payment.intent_created`, `payment.captured`, `payment.webhook_received`,
`payout.released`, `payout.approved`, `refund.requested`, `refund.approved`,
`refund.processed`.

**Internal ledger**

`ledger.adjusted`, `ledger.reversed`.

**Reconciliation**

`reconciliation.imported`, `reconciliation.item_<event>` (assignment, note,
resolution, waiver).

**PII**

`pii.revealed`, `pii.downloaded`, `pii.reveal_denied` (DENIED).

**Audit & alerts**

`audit.exported`, `alert.created`, `alert.resolved`.

**Security / webhooks / provider failures** (existing hooks, reused)

Authentication/session events where a hook exists; `payment.webhook_received`
with outcome; provider failure events with `outcome = FAILURE`.

## Search & export console

Route **`/ops/audit`** (web) over `GET /v1/admin/audit-events` (`audit:read`).

- Filter by actor, action, resource type/id, booking/payment/payout/refund id,
  outcome, source, provider reference, correlation id, and date range.
- Cursor pagination; no unbounded scan.
- Detail view shows before/after with redaction applied.
- Restricted export (`audit:export`) writes an `audit.exported` event first.
- The UI states clearly that records are append-only.

## Suspicious-action alerts

Deterministic rules only (no opaque model), evaluated over a recent event window
by `evaluateSuspiciousActions`:

| Rule | Severity | Trigger |
| --- | --- | --- |
| `repeated_denials` | warning | ≥ 5 denied actions by one actor in the window |
| `rapid_money_attempts` | critical | ≥ 3 money-movement actions in the window |
| `pii_access_threshold` | warning | ≥ 10 PII reveals/downloads in the window |
| `single_user_sensitive_volume` | warning | ≥ 8 sensitive actions by one actor |
| `self_approval_attempt` | critical | any `approval.self_approval_blocked` |
| `repeated_provider_failures` | warning | ≥ 3 provider failures in the window |

Context rules: `isHighValueReconciliation` (amount ≥
`RECONCILIATION_HIGH_VALUE_MINOR`) and `isOutsideApprovedWindow` (config change
outside an approved window). Alert creation and resolution are themselves
audited. Alerts are visible on **`/ops/audit`**.

> **Limitation:** evaluation is currently invoked on demand (route
> `POST /v1/admin/alerts/evaluate`) and from tests; a recurring job to run it on
> a schedule is a production follow-up.
