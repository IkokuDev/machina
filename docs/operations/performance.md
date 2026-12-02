# Performance, pagination & query discipline (Workstream L)

This is the performance contract for the platform. It covers the list-endpoint
pagination convention, the indexes that back it, the caching policy, response-time
targets by endpoint class, and the regression harness that enforces them.

## 1. Pagination convention

Every list endpoint returns a bounded page and an additive cursor. The contract
lives in one place — [`apps/api/src/lib/pagination.ts`](../../apps/api/src/lib/pagination.ts):

- **Request:** `?limit=<1..100>` (default 20) and optional `?cursor=<lastSeenId>`.
- **Response:** `{ items: [...], nextCursor: string | null }` — `nextCursor` is the
  `id` of the last row on the page; pass it back to fetch the next page. `null`
  means the caller has reached the end.
- **Determinism:** every paginated query orders by a *total* key —
  `[{ createdAt|updatedAt: "desc" }, { id: "desc" }]` — so a cursor always
  resolves to exactly one row. Never paginate on a non-unique sort alone.

Cursor (not offset) pagination is deliberate: the hot lists are newest-first and
grow continuously, so offset pages can skip or repeat rows as new rows arrive
between requests, and offset scans degrade as the offset grows.

Endpoints on the contract (all return `items` + `nextCursor`):

| Area | Endpoints |
| --- | --- |
| Directory | `/v1/directory/operators`, `/v1/directory/lowbeds` |
| Bookings | `/v1/bookings` |
| Payouts | `/v1/payouts` |
| Supply | `/v1/supply/suppliers`, `/machines`, `/operators`, `/lowbeds`, `/technicians` |
| Onboarding | `/v1/onboarding/operators`, `/v1/onboarding/lowbeds` |
| Quotes | `/v1/quotes`, `/v1/quotes/mine/active` |
| Sites | `/v1/sites` |
| Public search | `/v1/machines` (search reference implementation) |

Two endpoints intentionally cap rather than paginate, both documented in code:
the onboarding dashboard `GET /v1/onboarding/me` (a whole-workspace summary) and
dashboard aggregates in `/v1/reporting/*` — these are bounded collections, not
lists a user scrolls, so a defensive `take` ceiling is used instead of a cursor.

## 2. Indexes

Indexes were added only where a real query needed them (the schema already had
broad coverage). See migrations
[`20261202032700_add_performance_indexes`](../../packages/db/prisma/migrations/20261202032700_add_performance_indexes/migration.sql)
and
[`20261202050000_add_cursor_pagination_indexes`](../../packages/db/prisma/migrations/20261202050000_add_cursor_pagination_indexes/migration.sql).

Each index corresponds to a specific access path:

| Index | Backs |
| --- | --- |
| `booking_customerUserId_createdAt_idx` | customer booking list (cursor order) |
| `booking_createdAt_idx` | global booking list / newest-first |
| `payout_status_createdAt_idx` | payout queue (status filter + order) |
| `supplier_profile_organisationId_createdAt_idx` | supplier list |
| `operator_profile_primaryCityId_status_idx` | directory / supply operator filters |
| `machine_status_createdAt_idx` | public machine search |
| `lowbed_vehicle_status_primaryCityId_idx` | lowbed listing / availability by city |
| `audit_event_createdAt_idx` | audit trail newest-first |
| `quote_session_customerUserId_updatedAt_idx` | customer quote list |
| `quote_session_updatedAt_idx` | global quote list |
| `site_location_organisationId_createdAt_idx` | customer site list (org branch) |
| `site_location_createdById_createdAt_idx` | customer site list (creator branch) |

Availability conflict lookups (`booking`/`availability_hold` by resource +
`startAt`/`endAt`) already had composite window indexes and were left unchanged.

### Inspecting query plans

Run [`scripts/query-plans.sql`](../../scripts/query-plans.sql) against a database
seeded with realistic row volume:

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/query-plans.sql
```

Look for `Index Scan` (not `Seq Scan`) on the named index and estimated row
counts tracking actual counts. **Plans on a near-empty dev database are not
representative** — the planner correctly prefers sequential scans on tiny tables,
so this must be run against a seeded volume.

## 3. Caching

Low-churn, seed-owned reference reads are served through a tiny per-app in-process
TTL cache ([`apps/api/src/lib/cache.ts`](../../apps/api/src/lib/cache.ts)). It is
only used where serving a few seconds stale is safe; it is never used for
per-user, transactional or money-critical reads.

| Cache | TTL | Invalidation |
| --- | --- | --- |
| Catalogue (`/v1/catalogue/*`) | 60 s | TTL |
| City reference (`/v1/locations/cities`, `/cities/:code`) | 60 s | TTL |
| Pricing policy snapshot (`resolvePolicy`) | 15 s | TTL |
| Feature flags (`app.flags`) | 10 s | admin mutation calls `invalidate()` |

The policy cache is keyed by Fastify app instance (`WeakMap`) so isolated test
instances never share state, and its short TTL bounds how long a stale pricing
rule can influence a quote. Quotes and bookings still stamp the exact
`policySetId` + version they were priced under, so the number stays explainable.

Cached data is **not** an authorization boundary: it holds reference data only.

## 4. Rate limiting (expensive endpoints)

Opt-in per route (`@fastify/rate-limit`, `global: false`). Current limits:

| Endpoint | Limit |
| --- | --- |
| `POST /v1/auth/*` (OTP) | 5 / min |
| `POST /v1/quotes` | 30 / min |
| `POST /v1/quotes/:id/hold` | 20 / min |
| `GET /v1/quotes/:id/availability` | 120 / min |
| `GET /v1/machines` (search) | 120 / min |
| `GET /v1/directory/*` | 120 / min |
| `POST /v1/locations/geocode` | 60 / min |
| `POST /v1/assets` (upload) | 30 / min |
| `GET/POST /v1/bookings/confirm/:token` | 60 / min |
| Payment webhook | 600 / min |

## 5. Response-time targets by endpoint class

Measured server-side p95 at the stated concurrency (see §6). These are the
ceilings encoded in [`scripts/perf-targets.json`](../../scripts/perf-targets.json).

| Class | Endpoints | p95 target |
| --- | --- | --- |
| Liveness | `/health` | 50 ms |
| Readiness | `/health/ready` | 80 ms |
| Reference (cached) | `/v1/catalogue/*`, `/v1/locations/cities` | 100 ms |
| Search / listing | `/v1/machines`, `/v1/directory/*`, `/v1/bookings?limit=` | 400 ms |
| Quote compute / availability | `/v1/quotes/:id`, `/v1/quotes/:id/availability` | 500 ms |
| Mutations | hold / booking / payment create | 700 ms |
| Webhooks | inbound payment / check-in | 300 ms |
| Admin reporting / exports | `/v1/reporting/*`, admin queues | 1000 ms |

## 6. Load test & regression gate

[`scripts/loadtest.mjs`](../../scripts/loadtest.mjs) is a dependency-free harness:

```bash
# measure + regression check against a running API (informational targets)
LOAD_BASE_URL=http://localhost:4000 pnpm loadtest

# strict gate — fail on a breached p95 target (run in CI / on staging)
LOAD_ENFORCE_TARGETS=1 pnpm perf:check

# include authenticated scenarios
LOAD_BASE_URL=https://api.example.com LOAD_TOKEN="$JWT" pnpm perf:check

# record / refresh the baseline used for regression detection
pnpm loadtest:baseline
```

It fires `requestsPerScenario` requests per scenario at `concurrency` and reports
p50/p95/p99 and RPS. Two independent gates:

- **Regression / errors (always enforced):** exits non-zero when a scenario's p95
  regresses more than `regressionFactor` (default 1.5×) versus
  [`scripts/perf-baseline.json`](../../scripts/perf-baseline.json), or when any
  request returns 5xx / errors.
- **Absolute targets (gated by `LOAD_ENFORCE_TARGETS=1`):** exits non-zero when a
  scenario's p95 exceeds the §5 target. This is off by default so an informational
  run on a constrained dev box still succeeds; `pnpm perf:check` turns it on.

When the API is unreachable it prints `SKIP` and exits 0, so it is safe in a
pipeline that has not stood an environment up; set `LOAD_REQUIRE=1` to turn
unreachable into a failure.

Tunable via env: `LOAD_CONCURRENCY`, `LOAD_REQUESTS`, `LOAD_REGRESSION_FACTOR`.

### Measurement conditions (important)

The §5 targets are a **production contract** and must be measured on a
production-like host. Measured on the local embedded-Postgres dev container the
numbers are dominated by CPU throttling — a *sequential* `GET /health` alone
costs ~12 ms there — so the informational run will routinely show target breaches
(e.g. `/health` p95 well above 50 ms). That is an environment artefact, not a
regression. Record the baseline (`pnpm loadtest:baseline`) on the same
environment that will run the gate, so regression detection compares like with
like.

To wire this as a scheduled/CI gate: stand the API up against a seeded database
on the target environment, record a baseline once, then run `pnpm perf:check` and
let a non-zero exit fail the run. Refresh the baseline only on an intentional
performance change.

## 7. Limitations / follow-ups

- Load tests are run manually or on a schedule, not yet in the CI pipeline (the
  pipeline builds and tests but does not stand the API up).
- The query-plan script must be run by an operator against a seeded volume; there
  is no automated plan assertion.
- Caching is in-process only; a multi-instance deployment will hold one cache per
  instance (acceptable while the cached data is reference-only). A shared cache
  (Redis) is a later concern if reference read volume justifies it.
- Archival/retention of `audit_event` / `analytics_event` is not yet automated.
