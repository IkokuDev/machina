# Dependency Health Dashboard

The single readiness probe `GET /health/ready` reports the health of every
external dependency the request path relies on. It returns **503** when any
component is `down`, so a traffic shift fails closed.

## Endpoints

| Endpoint | Purpose | Response |
| --- | --- | --- |
| `GET /health` | liveness | `{status, service, appEnv, uptimeSeconds}` |
| `GET /health/ready` | readiness (dependency probe) | `{status, components, checkedAt}` |

## Components checked

| Component | Probe | `up` | `degraded` | `down` |
| --- | --- | --- | --- | --- |
| database | `SELECT 1` via Prisma | query succeeds | — | connection/query fails |
| storage | `checkStorage()` — dir writable (`local`) or `HeadBucket` (`s3`) | writable / bucket reachable | — | unwritable / bucket unreachable |
| payments | provider identity | live provider (`paystack`) | `mock` outside production | — |
| notifications | provider identity | live provider (`twilio`) | `console` outside production | — |
| queue | `background_job` counts | 0 pending, 0 dead-letter | backlog or dead-lettered jobs | store unreadable |

`degraded` is **acceptable locally and in staging** (mock/console stand-ins) but
means the dependency is not production-grade. In production the config guard
rails forbid mock/console entirely, so `degraded` cannot occur.

For the **queue** component `degraded` is not a placeholder: it means real work
is backed up or a job has exhausted its retries and been dead-lettered. The
request path does not depend on the worker, so a backlog never fails readiness
(503) — but it is surfaced here so the operator drains it via
`/ops/jobs` rather than discovering it from user complaints.

## Geospatial provider (intentionally off the readiness path)

The geospatial provider (Workstream E) is **not** a readiness component. The
default `manual` driver is fully offline, and a configured `google` / `mapbox`
driver degrades to the offline haversine estimate when its API is unreachable —
so a maps outage never blocks a quote or fails the readiness probe. Selecting a
live provider without its credential is instead caught by the **startup guard
rails** (fatal when deployed). See
[geospatial.md](file:///home/Sarugami/Documents/ProjectX/docs/operations/geospatial.md).

## Sample

```json
{
  "status": "ready",
  "service": "abuja-machinery-api",
  "appEnv": "staging",
  "components": {
    "database":      { "status": "up" },
    "storage":       { "status": "up", "detail": "s3" },
    "payments":      { "status": "up", "detail": "paystack" },
    "notifications": { "status": "up", "detail": "twilio" },
    "queue":         { "status": "up", "detail": "0 pending, 0 dead-letter" }
  },
  "checkedAt": "2026-12-01T09:00:00.000Z"
}
```

## Wiring into a load balancer

- Liveness probe → `GET /health` (restart pod on repeated failure).
- Readiness probe → `GET /health/ready` (remove from rotation on 503).
- Poll interval ≥ 10s; failure threshold ≥ 3 to avoid flapping.

## Gaps (tracked, not yet built)

- **Latency/error metrics** — readiness is binary; continuous metrics, dashboards
  and alerting (including queue-depth alerting) arrive in Workstream H.
- **Certificate-expiry checks** — supplier document expiry is data
  (`ComplianceDocument.expiresAt`); automated expiry alerting is Workstream H.
