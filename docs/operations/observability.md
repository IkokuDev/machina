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
| `abuja_error_reports_total` | counter | `result` | Server errors shipped to the error-tracking sink (`result`: `delivered`, `rejected`, `throttled`, `failed`). |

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
`ok` is silent. The escalation policy (who is paged, when, and how) lives in
[incident-response.md](./incident-response.md) §1–2.

## 4. Error tracking (§7)

Every server error (5xx) is already counted (`abuja_http_errors_total`) and
logged (pino, with the request's `x-request-id`). Error tracking adds the
*shipping* half: when `ERROR_TRACKING_WEBHOOK_URL` is set, the error handler
POSTs a structured event to a Sentry-class collector.

- **Where:** [errors.ts](file:///home/Sarugami/Documents/ProjectX/apps/api/src/plugins/errors.ts)
  calls `app.errorTracker.report(...)` for any 5xx; the sink itself is
  [error-tracking.ts](file:///home/Sarugami/Documents/ProjectX/apps/api/src/plugins/error-tracking.ts)
  over the pure
  [lib/error-tracking/index.ts](file:///home/Sarugami/Documents/ProjectX/apps/api/src/lib/error-tracking/index.ts).
- **Event:** `eventId`, `timestamp`, build identity (`source`, `appEnv`,
  `version`, `commit`), `code`, `status`, `message`, `stack`, `method`, route
  *pattern*, `url`, `requestId`, `traceId`, `spanId` and `userId`. No request
  bodies, no secrets — the same redaction discipline as the log stream.
- **Signature:** when `ERROR_TRACKING_SECRET` is set the delivery carries an
  `x-error-signature` HMAC-SHA256 over the raw body, so the collector can reject
  a spoofed report — the same verify-before-trust pattern as payment webhooks.
- **Bounded:** never throws and never awaits into the request path, so a dead
  collector cannot turn a 500 into a hang. `ERROR_TRACKING_MAX_PER_MIN` (default
  60) caps dispatches per process per minute so an outage loop cannot flood the
  sink; throttled events are still counted
  (`abuja_error_reports_total{result="throttled"}`).
- **Disabled by default:** with no URL the reporter is a no-op; a deployed
  environment with no sink logs a startup warning.

## 5. Distributed tracing (§7)

Correlation ids (`x-request-id`) already flow end-to-end. On top of that the API
speaks W3C Trace Context: it reads an inbound `traceparent`, continues that trace
(or starts a new one), mints a child span id for its own handling, and echoes a
`traceparent` header on the response.

- **Helpers:** [lib/tracing/index.ts](file:///home/Sarugami/Documents/ProjectX/apps/api/src/lib/tracing/index.ts)
  (`parseTraceparent`, `deriveTraceContext`, `formatTraceparent`). A malformed or
  all-zero header is rejected so junk never poisons the trace graph.
- **Plugin:** [tracing.ts](file:///home/Sarugami/Documents/ProjectX/apps/api/src/plugins/tracing.ts)
  sets `request.traceId` / `request.spanId`, binds `traceId` into the
  request-scoped logger, and sets `traceparent` and `x-trace-id` on the response.
- **Surfaced:** the trace id is attached to error envelopes and to every
  error-tracker event, so a 500 in the collector joins back to the exact request.

This is the *propagation* half of tracing (the identifiers a distributed system
must share); there is no span exporter yet — see Gaps.

## 6. Configuration

| Variable | Purpose | Default |
| --- | --- | --- |
| `METRICS_ENABLED` | Expose `GET /metrics` | `true` |
| `METRICS_TOKEN` | Bearer token required to scrape (recommended when deployed) | unset |
| `ALERT_WEBHOOK_URL` | Sink for critical-signal POSTs | unset |
| `ALERT_WEBHOOK_SECRET` | HMAC secret that signs alert deliveries | unset |
| `ERROR_TRACKING_WEBHOOK_URL` | Sink for 5xx error events; unset disables error tracking | unset |
| `ERROR_TRACKING_SECRET` | HMAC secret that signs error deliveries | unset |
| `ERROR_TRACKING_MAX_PER_MIN` | Error reports dispatched per minute, per process | `60` |

Alert thresholds live in code (`ALERT_THRESHOLDS`), not the environment.

## 7. RBAC

`observability:read` is granted to the platform roles `SUPER_ADMIN`,
`OPERATIONS_AGENT`, `FINANCE_ADMIN` and `COMPLIANCE_ADMIN`. Tenant customers and
company admins do not hold it, and the route also enforces the platform-staff
gate — so the board is never reachable cross-tenant.

## 8. Web console

`/ops/observability` renders the board (severity pills, per-signal detail with a
deep link, queue depth) and auto-refreshes every 30 s. It follows the same
`/ops` navigation and permission-rejection behaviour as the rest of the command
centre (Workstream D).

## 9. Verification

```bash
# Unit: registry rendering, quantiles, rates, permission wiring,
# trace-context parsing and the error-tracking delivery contract
pnpm --filter @abuja/api test:unit

# Scrape locally (open when METRICS_TOKEN is unset)
curl -s localhost:4000/metrics | head

# Board (platform-staff token)
curl -s -H "authorization: Bearer $ADMIN_TOKEN" localhost:4000/v1/admin/observability | jq .summary

# Trace propagation: the response echoes a traceparent that continues the inbound one
curl -sD - -o /dev/null -H "traceparent: 00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01" \
  localhost:4000/health | grep -i traceparent
```

Covered by `test/unit/metrics.test.ts`, `test/unit/tracing.test.ts`,
`test/unit/error-tracking.test.ts`, `test/unit/env-safety.test.ts` and the
observability cases in `test/e2e/failure-paths.test.ts` (Prometheus exposition
shape; board is platform-staff only; `alerts.evaluate` is registered).

## 10. Migration / rollback

No schema migration — the entire slice is in-process state plus configuration.
**Rollback** is configuration-only: set `METRICS_ENABLED=false` to withdraw the
scrape endpoint, clear `ALERT_WEBHOOK_URL` to stop alert deliveries, clear
`ERROR_TRACKING_WEBHOOK_URL` to stop error shipment, or redeploy the previous
artefact. Nothing persists that a rollback must undo.

## 11. Gaps (tracked, not yet built)

- **Span export / sampling policy** — trace *context* is propagated (W3C
  `traceparent` in and out) and the ids are attached to errors, but spans are not
  exported to a tracing backend yet; adding an OTel exporter does not change the
  wire format.
- **Dashboards-as-code** — the board is in-app; no Grafana/alerting-as-code.
- **On-call rotation tooling** — severity and escalation are documented
  ([incident-response.md](./incident-response.md)); a paging system (PagerDuty
  etc.) and rotation are an operational choice, not code.
- **Metrics are per-process** — with multiple API replicas each exposes its own
  counters; a scraper must aggregate (a real metrics backend solves this).
