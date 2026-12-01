# Observability (Workstream H)

The platform's observability surface answers two questions:

1. **"Is the system healthy right now?"** — a severity-scored board an operator
   reads like the exception queue, at `GET /v1/admin/observability`.
2. **"What are the raw numbers?"** — a Prometheus text endpoint a scraper pulls,
   at `GET /metrics`.

Both are derived from the *same* in-process instruments, so the console and the
scraper never disagree. Nothing is cached or estimated: metrics come from a
dependency-free registry, and the queue/ledger signals are derived on read from
the transactional tables.

## 1. Metrics

A small registry ([registry.ts](file:///home/Sarugami/Documents/ProjectX/apps/api/src/lib/metrics/registry.ts))
implements counters, gauges and histograms and renders the Prometheus text
exposition format. It is wired by the [metrics plugin](file:///home/Sarugami/Documents/ProjectX/apps/api/src/plugins/metrics.ts).

| Metric | Type | Labels | Meaning |
| --- | --- | --- | --- |
| `abuja_http_requests_total` | counter | `method`, `route`, `status` | Requests handled. `route` is the **route pattern** (`/v1/bookings/:id`), never the resolved path, so cardinality stays bounded. |
| `abuja_http_request_duration_seconds` | histogram | `method`, `route` | Latency (5 ms → 10 s buckets). |
| `abuja_http_errors_total` | counter | `code` | Requests that produced an error envelope, by stable error code. |
| `abuja_webhook_events_total` | counter | `provider`, `event`, `result` | Inbound provider webhooks (`result`: `queued`, `duplicate`, `ignored`, `signature_rejected`, `no_reference`). |
| `abuja_upload_attempts_total` | counter | `kind`, `result` | Uploads through the object-storage pipeline (`result`: `success`, `rejected`). |
| `abuja_jobs_processed_total` | counter | `type`, `result` | Finished background jobs (`result`: `succeeded`, `failed`, `dead_letter`, `unhandled`). |
| `abuja_queue_depth` | gauge | `status` | Background jobs per status, sampled at scrape/board time. |

### Security & cardinality

- Metrics never carry user identifiers or free-text: labels are bounded sets.
- Unmatched requests share an `unmatched` route label rather than echoing an
  attacker-controlled path.
- `GET /metrics` is gated by `METRICS_ENABLED`; when `METRICS_TOKEN` is set the
  scrape must present `Authorization: Bearer <token>` (compared in constant time).
  A deployed environment without a token logs a startup warning.

## 2. The operational board

`GET /v1/admin/observability` (permission `observability:read`, platform staff
only) returns signals scored `ok | warning | critical`, plus a queue-depth
breakdown:

| Signal | Source | Warn | Critical |
| --- | --- | --- | --- |
| Pending background jobs | `background_job` count | ≥ 50 | ≥ 500 |
| Dead-lettered jobs | `background_job` count | ≥ 1 | ≥ 5 |
| Server error rate (5xx share) | `abuja_http_requests_total` | ≥ 2% | ≥ 10% |
| Request latency p95 | `abuja_http_request_duration_seconds` | ≥ 1000 ms | ≥ 3000 ms |
| Upload rejection rate | `abuja_upload_attempts_total` | ≥ 10% | ≥ 30% |
| Webhook rejection rate | `abuja_webhook_events_total` | ≥ 5% | ≥ 20% |
| Ledger reconciliation findings | `reconciliationFindings` | — | any |

Thresholds are named constants in
[service.ts](file:///home/Sarugami/Documents/ProjectX/apps/api/src/modules/observability/service.ts)
(`ALERT_THRESHOLDS`) — one source of truth, tunable once the pilot's traffic
profile is known. Rejection/error rates report `null` ("no traffic") rather than
`0%` when there is no denominator, so "healthy because nothing happened" is
distinguishable from "healthy under load".

## 3. Alerting & severity / on-call

A recurring background job `alerts.evaluate` (every 5 minutes) evaluates the
board. When any signal is `critical` it:

1. writes an append-only audit event `observability.alert_fired`, and
2. if `ALERT_WEBHOOK_URL` is set, POSTs the critical signals as JSON.

When `ALERT_WEBHOOK_SECRET` is set the delivery is signed with an
`x-alert-signature` HMAC-SHA256 header over the raw body — the same
verify-before-trust pattern used for payment webhooks, so the sink can reject a
spoofed delivery.

The job runs on the durable queue (Workstream B), so a missed evaluation is
retried rather than silently skipped. A failing alert sink is logged, never
thrown into the job's own bookkeeping.

**Severity model:** `critical` pages a human, `warning` is a work-queue item,
`ok` is silent. There is no automated escalation yet — see Gaps.

## 4. Configuration

| Variable | Purpose | Default |
| --- | --- | --- |
| `METRICS_ENABLED` | Expose `GET /metrics` | `true` |
| `METRICS_TOKEN` | Bearer token required to scrape (recommended when deployed) | unset |
| `ALERT_WEBHOOK_URL` | Sink for critical-signal POSTs | unset |
| `ALERT_WEBHOOK_SECRET` | HMAC secret that signs alert deliveries | unset |

Alert thresholds live in code (`ALERT_THRESHOLDS`), not the environment.

## 5. RBAC

`observability:read` is granted to the platform roles `SUPER_ADMIN`,
`OPERATIONS_AGENT`, `FINANCE_ADMIN` and `COMPLIANCE_ADMIN`. Tenant customers and
company admins do not hold it, and the route also enforces the platform-staff
gate — so the board is never reachable cross-tenant.

## 6. Web console

`/ops/observability` renders the board (severity pills, per-signal detail with a
deep link, queue depth) and auto-refreshes every 30 s. It follows the same
`/ops` navigation and permission-rejection behaviour as the rest of the command
centre (Workstream D).

## 7. Verification

```bash
# Unit: registry rendering, quantiles, rates, permission wiring
pnpm --filter @abuja/api test:unit

# Scrape locally (open when METRICS_TOKEN is unset)
curl -s localhost:4000/metrics | head

# Board (platform-staff token)
curl -s -H "authorization: Bearer $ADMIN_TOKEN" localhost:4000/v1/admin/observability | jq .summary
```

Covered by `test/unit/metrics.test.ts` and the observability cases in
`test/e2e/failure-paths.test.ts` (Prometheus exposition shape; board is
platform-staff only; `alerts.evaluate` is registered).

## 8. Migration / rollback

No schema migration — the entire slice is in-process state plus configuration.
**Rollback** is configuration-only: set `METRICS_ENABLED=false` to withdraw the
scrape endpoint, clear `ALERT_WEBHOOK_URL` to stop alert deliveries, or redeploy
the previous artefact. Nothing persists that a rollback must undo.

## 9. Gaps (tracked, not yet built)

- **Error tracking service** — errors are counted and logged with a stable shape
  but not shipped to a Sentry-class backend.
- **Distributed tracing** — correlation IDs flow end-to-end (Workstream A) but
  there are no spans.
- **Dashboards-as-code** — the board is in-app; no Grafana/alerting-as-code.
- **On-call rotation / escalation** — severity is modelled; paging policy is not.
- **Metrics are per-process** — with multiple API replicas each exposes its own
  counters; a scraper must aggregate (a real metrics backend solves this).
