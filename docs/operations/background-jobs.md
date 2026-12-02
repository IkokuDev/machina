# Background Jobs (Durable Queue)

Workstream B. The platform must perform work the request path must not block on —
expiring holds, sweeping stale quotes, re-pinging unconfirmed parties, retrying
failed notifications, and applying payment webhooks. That work is durable: the
**database is the queue**, so a process crash delays work, it never loses it.

## Why a DB-backed queue

- **No new infrastructure.** The queue is a table (`background_job`) in the same
  Postgres the app already requires — no Redis/RabbitMQ to run, back up, or page
  someone about at pilot scale.
- **Durability for free.** Enqueue and the business write can share a
  transaction; a job survives restarts because it is a committed row.
- **Visibility.** Every job is inspectable and operable from the admin console
  (`/ops/jobs`) without a separate broker UI.

The trade-off is throughput. Optimistic claiming is sufficient for pilot volumes;
if the queue saturates, move to `SELECT … FOR UPDATE SKIP LOCKED` or an external
broker without changing the handler contract.

## Model

`BackgroundJob` → table `background_job`:

| Field | Meaning |
| --- | --- |
| `id` | cuid |
| `queue` | logical lane (default `default`) |
| `type` | registry key of the handler to run |
| `payloadJson` | handler input; must be JSON-serialisable |
| `status` | `PENDING` · `RUNNING` · `SUCCEEDED` · `FAILED` · `DEAD_LETTER` · `CANCELLED` |
| `priority` | higher runs first (default 0) |
| `runAt` | earliest time the job may run |
| `attempts` / `maxAttempts` | retry ceiling |
| `idempotencyKey` | nullable, **unique** — deduplicates enqueues |
| `lockedAt` / `lockedBy` | worker claim lease |
| `startedAt` / `finishedAt` | run window |
| `lastError` | most recent failure message |
| `resultJson` | handler's returned summary |

Indexes: `(status, runAt)`, `(queue, status, runAt)`, `(type, status)`, plus the
unique `idempotencyKey`.

## Lifecycle

```
enqueue ─▶ PENDING ─(claim)─▶ RUNNING ─┬─ success ─▶ SUCCEEDED
                                       └─ failure ─┬─ attempts < max ─▶ PENDING (runAt = now + backoff)
                                                   └─ attempts ≥ max ─▶ DEAD_LETTER
PENDING/DEAD_LETTER/FAILED/CANCELLED ─(admin retry)─▶ PENDING
PENDING ─(admin cancel)─▶ CANCELLED   (RUNNING cannot be cancelled)
```

- **Claiming is optimistic.** `claimDueJobs` reads due rows, then `updateMany`
  each one guarded on `status = PENDING`. Exactly one worker wins each race.
- **At-least-once.** A `RUNNING` job whose worker died is reclaimed by
  `reclaimStaleJobs` (lock older than `staleLockMs`) and re-run. **Every handler
  must therefore be idempotent.**
- **Recurring jobs re-arm after success.** The worker enqueues the next
  occurrence; a recurring handler never schedules itself. This survives a crash
  between "finished" and "next queued", and keeps scheduling in one place.

## Job types (registry)

Defined in [handlers.ts](file:///home/Sarugami/Documents/ProjectX/apps/api/src/lib/jobs/handlers.ts).

| Type | Trigger | Recurring | Max attempts | Does |
| --- | --- | --- | --- | --- |
| `sweep.hold_expiry` | recurring | 1 min | 3 | Expire `ACTIVE` holds past `expiresAt`; expire the quote; audit `hold.expired`; track `quote_abandoned` |
| `sweep.quote_expiry` | recurring | 5 min | 3 | Expire quotes past `expiryAt` |
| `sweep.booking_reminders` | recurring | 5 min | 3 | SMS re-ping `PENDING` participants not notified in 30 min, capped at 24 h age |
| `sweep.notification_retry` | recurring | 2 min | 3 | Enqueue `notification.redeliver` for recently `FAILED` notifications (24 h window) |
| `notification.redeliver` | enqueued by the sweep | — | 3 | Re-send one notification; throws to retry so failures back off |
| `payment.webhook_apply` | enqueued by the webhook route | — | 8 | Apply a verified provider payment to its intent (escrow walk) |
| `reconcile.ledger` | recurring | 15 min | 3 | Reconcile the ledger against settled records; audit `finance.reconciliation_discrepancy` when findings exist |
| `alerts.evaluate` | recurring | 5 min | 3 | Evaluate alert rules and deliver to `ALERT_WEBHOOK_URL` when configured |
| `sweep.document_expiry` | recurring | 6 h | 3 | Alert on expiring/expired supplier compliance documents and operator credentials; audit `document.expiry_alerted` per (document, window) |
| `digest.pilot_scorecard` | recurring | 24 h | 3 | Emit the daily pilot scorecard digest |

Recurring cadence is the *interval*; the worker also *ensures* one live job per
recurring type every 30 s, so a deleted or lost recurring job self-heals.

## Retry & backoff

[backoff.ts](file:///home/Sarugami/Documents/ProjectX/apps/api/src/lib/jobs/backoff.ts)
computes exponential backoff with jitter: base 5 s, ceiling 6 h, ±20% jitter.
`attempt` is the count of the attempt that just failed (attempt 1 → ~5 s,
attempt 2 → ~10 s, …). Jitter prevents a fleet of failed jobs from stampeding
the provider on the same tick.

When `attempts >= maxAttempts` the job moves to `DEAD_LETTER` — parked, not
retried, for a human to inspect and either fix + retry or cancel.

## Dead-letter handling

A dead-lettered job is a persistent failure. Operators see the count on the
readiness probe (`queue` component → `degraded`) and in `/ops/jobs`, where they
can read `lastError`, then **Retry** (re-queues with attempts reset) or
**Cancel**. Unknown job types are dead-lettered immediately rather than retried
forever.

## Running the worker

Two deployment shapes, same code:

- **In-process** (default). `JOBS_WORKER_ENABLED=true` starts the polling worker
  inside the API on `onReady`. Simplest for pilot/staging.
- **Dedicated process.** Set `JOBS_WORKER_ENABLED=false` on the API and run
  `pnpm dev:worker` (dev) or `pnpm start:worker` (built `dist/worker.js`). Scale
  workers independently of API instances.

Both share the same DB queue; run several workers safely because claiming is
atomic. Each worker has a unique id (`pid` + random suffix).

Worker defaults: poll every 2 s, concurrency 5, reclaim locks older than 5 min,
60 s per-handler timeout. A handler that exceeds the timeout is treated as failed
(and retried/dead-lettered), so one wedged job cannot hold a slot forever.

## Environment variables

| Variable | Default | Meaning |
| --- | --- | --- |
| `JOBS_WORKER_ENABLED` | `true` | Run the polling worker inside the API |
| `JOBS_POLL_INTERVAL_MS` | `2000` | Worker poll cadence |
| `JOBS_CONCURRENCY` | `5` | Jobs claimed per tick |

See [.env.example](file:///home/Sarugami/Documents/ProjectX/.env.example).

## Admin surface

`apps/api/src/modules/jobs/routes.ts` (permission `job:read` / `job:manage`):

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/admin/jobs` | List jobs (filter by status/type/queue) + status counts |
| `GET` | `/v1/admin/jobs/types` | Registered job types + labels |
| `GET` | `/v1/admin/jobs/:id` | One job |
| `POST` | `/v1/admin/jobs/run` | Drain the queue now (run a batch) |
| `POST` | `/v1/admin/jobs/:id/retry` | Re-queue a terminal job (audited `job.retried`) |
| `POST` | `/v1/admin/jobs/:id/cancel` | Cancel a non-running job (audited `job.cancelled`) |

Web console: [apps/web/src/app/ops/jobs/page.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/ops/jobs/page.tsx).

## Health & observability

`GET /health/ready` includes a `queue` component: `up` (0 pending, 0
dead-letter), `degraded` (backlog or dead-lettered jobs — visible, never 503), or
`down` (store unreadable). See
[dependency-health.md](file:///home/Sarugami/Documents/ProjectX/docs/operations/dependency-health.md).
Metrics/alerting on queue depth arrive in Workstream H.

## Testing

- Unit: `apps/api/test/unit/jobs.test.ts` (backoff growth, ceiling, jitter band).
- e2e: `apps/api/test/e2e/happy-path.test.ts` — idempotent enqueue + `runOnce`
  reaching `SUCCEEDED`, and the hold-expiry sweep expiring both hold and quote.
- e2e disables the polling worker (`JOBS_WORKER_ENABLED=false` in
  `e2e-env.ts`) and drives the queue deterministically via `app.jobs.runOnce()`.

```bash
pnpm --filter @abuja/api test:unit
pnpm --filter @abuja/api test:e2e
```

## Migration & rollback

- **Migration:** `20261201090000_add_background_jobs` creates the `JobStatus`
  enum, the `background_job` table, its unique key and indexes. Additive only —
  no existing table is touched.
- **Rollback:** stop the worker(s) first (`JOBS_WORKER_ENABLED=false` in-process
  or stop the dedicated process) so nothing is mid-claim, then
  `DROP TABLE "background_job"; DROP TYPE "JobStatus";`. Losing the table loses
  only queued/again-derivable work: holds/quotes still expire via their own
  timestamps on next sweep after the table is recreated, and pending webhooks can
  be replayed from the provider. No financial record lives only in the queue.

## Gaps (tracked)

- Queue-depth metrics + alerting (Workstream H).
- Scheduled reconciliation job (Workstream F) will register here too.
- Low-bandwidth offline sync worker (Workstream J).
