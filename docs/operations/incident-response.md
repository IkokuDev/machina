# Incident Response, Emergency Shutdown & Rollback

Audience: on-call engineer, operations lead, finance admin. Pairs with
[deployment-runbook.md](./deployment-runbook.md), [backup-and-restore.md](./backup-and-restore.md),
[observability.md](./observability.md) and [finance-hardening.md](./finance-hardening.md).

---

## 1. Severity levels

| Level | Meaning | Examples | Response |
| --- | --- | --- | --- |
| **SEV-1** | Money, data integrity or availability at risk; users cannot transact | Payment double-posted, ledger corruption, API down, data leak | Immediate page; incident lead; consider emergency shutdown (§3); post-incident review within 48h |
| **SEV-2** | Degraded core flow, workaround exists | Webhooks failing but retryable, queue backlog, one dependency down | Page during hours; mitigate within the same day |
| **SEV-3** | Localised or cosmetic | Single failed upload, one booking stuck, dashboard stale | Ticket; fix in normal flow |
| **SEV-4** | Informational | Elevated latency, warning-severity signal | Track; review at the next ops review |

Signals that auto-escalate to SEV-1: negative escrow balance, a paid payout with
no ledger backing, unresolved duplicate payment, `/health/ready` reporting a `down`
component, or a critical alert from the observability board
(`GET /v1/admin/observability`).

### Detection sources

An incident is usually noticed through one of these, in rough order of urgency:

| Source | What it tells you | Where |
| --- | --- | --- |
| Critical alert webhook | The board has a `critical` signal (queue dead-letter, 5xx spike, reconciliation finding) | `ALERT_WEBHOOK_URL` (signed `x-alert-signature`); audited as `observability.alert_fired` |
| Error tracker | Individual 5xx events with stack, route, `requestId` and `traceId` | `ERROR_TRACKING_WEBHOOK_URL` (signed `x-error-signature`) |
| Readiness probe | A dependency is `down` | `GET /health/ready` (LB / uptime monitor) |
| Board / metrics | Trend before it becomes an alert | `/ops/observability`, `GET /metrics` |
| Support report | A user or operator spotted it first | ops channel |

Escalation path: the on-call engineer owns the first 15 minutes (§2), declares the
level, and — for SEV-1 — names an incident lead and notifies the operations lead
and finance admin. The alert webhook and the error tracker are the two automated
feeds that page a human; neither yet integrates a pager product (see
[observability.md](./observability.md) §11).

---

## 2. First 15 minutes (any SEV)

1. **Declare** the level and a single incident lead in the ops channel.
2. **Capture evidence**: correlation id (`x-request-id`) and trace id
   (`x-trace-id` / `traceparent`) from the failing response, the request time, the
   affected booking/payout/refund id, the error-tracker event for the 5xx (if
   one was shipped), and the observability board state. Do not "fix forward"
   before this is recorded.
3. **Contain** using the smallest lever: a feature flag kill switch, a rate-limit
   change, or the emergency shutdown (§3).
4. **Communicate** a holding statement to affected parties; no financial
   speculation.
5. **Preserve** the audit trail — never delete rows to "clean up"; corrections are
   new, superseding records.

---

## 3. Emergency shutdown

Ordered, least-destructive first.

1. **Pause new bookings (soft stop).** Set the pilot concurrent-booking cap to
   `0` via `PATCH /v1/admin/pilot/config` (or the `/ops/pilot` console). Existing
   bookings are untouched; new ones are refused with a recorded reason.
2. **Close the pilot gate.** Disable the pilot config row entirely (delete it =
   "controls off" is *permissive*, so prefer cap `0` for a hard stop). To stop a
   specific risky behaviour, use its feature flag kill switch in `/ops/flags`
   (e.g. `geo.live_provider`).
3. **Stop payment intake (SEV-1 financial).** Set `PAYMENTS_PROVIDER` to `mock`
   is **not** a production option (fatal at boot). Instead:
   - Remove the provider secret / rotate it at the provider dashboard, or
   - Scale the API to zero after draining, or
   - Block the webhook path at the edge (WAF/LB) while keeping the API serving
     reads. Already-captured webhooks will be retried by the provider and are
     idempotent, so nothing is lost.
4. **Stop the worker.** Set `JOBS_WORKER_ENABLED=false` (API) and stop the
   dedicated worker. Queue rows persist in `background_job`; restarting the
   worker resumes them. A queue backlog is never a data-loss event.
5. **Full stop.** Drain the API (SIGTERM → graceful shutdown), then stop the web
   tier. Keep the database up for inspection unless it is the fault.

Record every shutdown action with timestamp, actor and reason.

---

## 4. Payment incident handling

| Symptom | Immediate action | Recovery |
| --- | --- | --- |
| Duplicate webhook | None — the `paystack.webhook` idempotency key makes replays a no-op | Verify no second ledger entry; if one exists, post a reversing entry (§5) |
| Payment captured, booking not advanced | Inspect the `payment.webhook_apply` job state in `/ops/jobs` | Retry the job; the handler is idempotent |
| Underpayment | Already rejected by `applyPaymentSuccess` | Finance decides refund vs. shortfall collection; record the decision |
| Overpayment beyond tolerance | Already rejected | Refund the excess via `POST /v1/bookings/:id/refunds` (dual control above threshold) |
| Ledger discrepancy flagged | `reconciliation_flag` exception on `/ops/finance` | Compare provider settlement to the ledger; correct with a reversing entry + reason |
| Payout released without approval | SEV-1 | Freeze further releases; finance review; record an override with a named approver |

**Never** edit or delete a ledger row. Corrections are append-only reversals
(`reversesEntryId`).

---

## 5. Data correction policy

- Financial records: append a reversing `EscrowLedgerEntry`; never `UPDATE`/`DELETE`.
- Audit events: append-only; never mutate.
- Operational evidence (PDI, check-in, documents): supersede with a new record;
  never delete.
- Booking state: move only along legal transitions (`assertTransition`); an
  illegal jump is itself a SEV-2 bug to investigate.

---

## 6. Rollback & forward-recovery

### 6.1 Application rollback

The API and web are stateless; roll back by redeploying the previous image/tag
(see [ci-cd.md](./ci-cd.md)). Migrations are **additive by convention** (new
tables/columns/enums), so a previous application version keeps working against a
newer schema, making app rollback independent of the database.

### 6.2 Database migration rollback

Prefer **forward recovery**: fix with a new additive migration. `prisma migrate
deploy` only moves forward and never auto-drops data.

- Before any release: take a snapshot (§7) and run `pnpm db:migrate:status`.
- To recover from a bad migration at the data level: restore the pre-deploy
  snapshot (§7) into a clean database, verify, then cut over.
- Never run `prisma migrate reset` against staging/production — it drops the
  database. It exists for local dev only.

### 6.3 Post-rollback validation

1. `pnpm db:migrate:status` — confirm the migration set matches the running code.
2. `pnpm smoke` against the rolled-back target (see §8).
3. Re-run the reconciliation view on `/ops/finance`; confirm no new discrepancies.

---

## 7. Backup & restore

Procedure and retention: [backup-and-restore.md](./backup-and-restore.md).
Rehearsal drill (run before a production release and after any tooling change):

```bash
SOURCE_DATABASE_URL=postgresql://…/prod \
SCRATCH_DATABASE_URL=postgresql://…/restore_drill \
./scripts/backup-restore-drill.sh
```

A restore is only proven when the drill completes and the restored row counts are
non-zero for the core tables (`booking`, `escrow_ledger_entry`, `payout`,
`payment_intent`, `audit_event`, `user`).

---

## 8. Post-deployment smoke test

Run after every release:

```bash
SMOKE_BASE_URL=https://api.example.com pnpm smoke
```

Probes liveness, readiness (all dependencies `up`), the root banner, an anonymous
401 on the admin surface, and the public catalogue. Non-zero exit = roll back.

---

## 9. Post-incident review

Within 48h of a SEV-1/SEV-2, record: timeline, root cause, blast radius (bookings
and naira affected), detection gap, the fix, and the follow-up backlog items with
owners. Amend this runbook if the response exposed a gap.
