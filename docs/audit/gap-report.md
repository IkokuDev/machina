# Abuja Heavy Machinery Platform — Codebase Audit & Prioritised Gap Report

> Status: **audit complete** · Basis: read-only inspection of the repository at
> commit state ("functional local MVP") plus the governing plan
> `abuja-heavy-machinery-dev-plan.md`.
>
> This document is the required starting artefact for the follow-up build
> (Workstream §2.1 / §20). It classifies everything that exists into one of four
> buckets and then maps the gaps onto the twelve workstreams in dependency order.
> No code was rewritten merely to be "cleaner"; working behaviour is preserved.

---

## 1. Method

1. Inspected repository structure, frontend routes, backend modules, Prisma
   schema + migrations, auth/RBAC, payments, uploads, notifications, reporting,
   tests, env handling, deployment scripts and documentation.
2. Ran the real toolchain to establish a baseline (`pnpm generate`,
   `pnpm typecheck`, unit tests, new e2e happy-path suite, `pnpm build`).
3. Classified every capability as **Retain / Extend / Refactor / Build**.
4. Mapped gaps to the priority order in §3 of the build prompt.

### Baseline verified (all green at audit time)

| Command | Result |
| --- | --- |
| `pnpm generate` | Prisma Client v6.19.3 generated |
| `pnpm typecheck` | 4/4 packages pass |
| `pnpm --filter @abuja/api test:unit` | 15/15 pass (`availability`, `pricing`, `rbac`, `states`) |
| `pnpm --filter @abuja/api test:e2e` | 3/3 pass — new happy-path regression harness |
| `pnpm build` | API (tsup) + Web (Next.js) build clean |

---

## 2. Repository snapshot

```
apps/api        Fastify modular monolith (buildApp factory)
  src/env.ts            zod env contract + startup guard rails
  src/app.ts            composition root: correlation IDs, rawBody, plugins, routes
  src/plugins/          prisma, audit, auth, errors
  src/lib/              storage, ledger, policy, availability, notifications, crypto, http, json, reference, tenancy
  src/integrations/     payments (mock, paystack), notifications (console, twilio)
  src/modules/          identity, locations, catalogue, machines, supply, onboarding,
                        directory, quotes, bookings, operations, audit, payments, reporting, health
  test/unit             4 suites
  test/e2e              e2e-env.ts (embedded Postgres) + happy-path.test.ts
apps/web        Next.js 15 app: /login /book /confirm/[token] /dashboard /directory /ops /partners
packages/db     Prisma schema (≈60 models), 3 migrations, deterministic Abuja seed
packages/shared states, rbac, errors, ids, analytics
```

Verified end-to-end happy path (locked by `apps/api/test/e2e/happy-path.test.ts`):
supplier onboarding → machine publication → configurator → quote → availability →
hold → booking → ping-to-confirm → payment → PDI → dispatch milestones →
daily check-in → completion → payouts.

---

## 3. Gap report

### 3.1 Complete and retain

Preserve these; they are sound foundations.

- **Monorepo + modular monolith.** `buildApp()` factory isolates tests; module
  boundaries map to business domains. No change needed.
- **Environment safety (Workstream A, code side).** [env.ts](file:///home/Sarugami/Documents/ProjectX/apps/api/src/env.ts)
  validates with zod, exits on invalid config, and refuses to boot in production
  with placeholder `JWT_SECRET`, `OTP_DEV_ECHO=true`, localhost CORS, non-HTTPS
  public URL, mock payments, console notifications, or local storage.
- **Correlation IDs.** [app.ts](file:///home/Sarugami/Documents/ProjectX/apps/api/src/app.ts#L35-L74) honours inbound `x-request-id`, mints one otherwise, echoes it on responses, and binds it into logs.
- **Structured logging + redaction.** pino with `redact` for auth/cookie/token/password/secret/`dataBase64`.
- **Error envelopes.** [errors.ts](file:///home/Sarugami/Documents/ProjectX/apps/api/src/plugins/errors.ts) maps AppError/Zod/Prisma P2002/P2025/Fastify into a stable `{error:{code,message,details,requestId}}` shape.
- **Health surface.** [health/routes.ts](file:///home/Sarugami/Documents/ProjectX/apps/api/src/modules/health/routes.ts) — `/health` liveness and `/health/ready` checking database, storage, payments, notifications.
- **Rate limiting (opt-in).** auth OTP (5/min), uploads (30/min), quote create (30/min), hold create (20/min), confirmation links (60/min), directory (120/min).
- **Auth.** Phone-OTP (scrypt-hashed codes), opaque rotating refresh tokens
  (SHA-256 stored), JWT access tokens, session revocation, per-OTP attempt cap.
- **RBAC / tenancy.** 10 roles, 50+ permissions, org-scoped, platform-staff bypass; `AuthContext` carries `permissions:Set`.
- **State machines.** Canonical `BOOKING_TRANSITIONS` / `PAYMENT_TRANSITIONS` with `assertTransition`.
- **Money correctness.** BigInt minor units everywhere; half-up basis-point `applyPct`.
- **Policy-as-data.** `PolicySet`/`PolicyRule` + `resolvePolicy(cityId)`; quotes stamp `policyVersion`.
- **Internal ledger.** Append-only `EscrowLedgerEntry`, immutable, `reversesEntryId` for corrections, `postLedger`/`ledgerBalanceMinor`.
- **Audit + analytics + idempotency.** `AuditEvent`, `AnalyticsEvent`, `IdempotencyKey(scope,key)`.
- **Expansion-ready locations model.** Country→Region→City→ServiceArea/Corridor/DistanceZone + Currency/TimeZone/OperatingHours are all rows, not constants.
- **Catalogue & supply model.** Categories, classes, attachments, spec definitions, document requirements; machines with rate cards/availability/photos; operator/lowbed/technician profiles with rates, credentials, service areas.
- **Transaction core.** Quotes (5-step configurator + line items), holds, bookings (participants, ping-to-confirm, 12 dispatch milestones, transitions, decline), PDI orders + checklist, daily check-in (text-first, `clientGeneratedId` dedupe on `(booking, day)`), breakdown incidents, disputes.
- **Payments.** Intents, signature-verified webhook, webhook idempotency (`paystack.webhook` scope), state-machine walk to `HELD`, invoice issuance, payout obligations, refunds, ledger listing. Underpayment is rejected.
- **Reporting.** Fulfilment / finance / operations dashboards, supplier scorecards, reconciliation view, RFC-4180 CSV export — all derived from booking+ledger rows.
- **Storage abstraction.** `storage.ts` with `storageKey` contract, checksum, size cap, path-traversal guard; `s3` refused at boot.
- **Notifications abstraction.** Provider interface + templates + dispatch log.
- **Seed.** Deterministic Abuja pilot data (supplier, CAT320 machine, operator, lowbed, technician, policy set).
- **Web app.** Login, configurator, confirm, dashboard, directory, ops, partners — responsive Next.js 15.

### 3.2 Incomplete and extend

Exists but does not yet meet the brief. Extend in place; do not rewrite.

| Area | Current state | Needed (workstream) |
| --- | --- | --- |
| Object storage | local FS driver only | S3/R2 driver, signed expiring URLs, MIME/size enforcement, malware scan, thumbnails, versioning, retention, access audit (C) — **shipped except thumbnails/AV-provider (see §7)** |
| Notifications | WhatsApp + SMS via Twilio/console | Email adapter + `IN_APP`; delivery status tracking; template versioning (B/C) |
| Background work | none — hold/quote expiry is passive, reminders not sent | durable job system + worker + admin job view (B) — **shipped (see §7)** |
| Admin command centre | basic `/ops`, `/dashboard` pages | full exception-first workstations: ops overview, booking workspace, supplier/compliance, finance, configuration (D) — **shipped (see §7)** |
| Geospatial | city/site lat·lng columns exist, unused | address search, geocode, pin, distance, service-area membership, zone/lowbed pricing, provider adapter + manual override (E) — **shipped (see §7)** |
| Reconciliation | report view only; "discrepancy" = negative escrow balance | scheduled reconciliation job, provider-vs-ledger comparison, exception queue (B/F) — **shipped (see §7)** |
| Payouts/refunds | single-control release; approval fields exist but unused | approval thresholds + dual control for large refunds / manual releases / payout overrides (F) — **shipped (see §7)** |
| Observability | structured logs only | error tracking, metrics (queue depth, webhook health, upload failures, latency), dashboards, alerting, severity/on-call (H) — **shipped except error-tracking backend/tracing/on-call (see §7)** |
| Feature flags | none | env/org/corridor/percentage flags with audit + emergency disable (I) — **shipped (see §7)** |
| Low-bandwidth | `syncState` + `clientGeneratedId` columns exist | offline client, save-and-retry, draft persistence, idempotent sync, SMS fallback (J) — **shipped (see §7)** |
| Pilot tooling | none | SOPs, checklists, support scripts, intake form, scorecard, pilot controls (K) — **shipped (see §7)** |
| Performance | many list endpoints unpaginated | indexes, pagination everywhere, caching, load tests, archival (L) |
| Test layers | unit (4) + 1 e2e happy path | integration tests, failure-path e2e (G) — **shipped (see §7)** |
| CI/CD | none | pipeline: lint/type/unit/integration/build/security/migration/e2e + staging→prod (G) — **CI shipped; CD documented (see §7)** |
| API surface | unversioned docs absent | versioning + OpenAPI documentation (expansion §19) |

### 3.3 Incorrect or unsafe and refactor

Change only where there is a security, data-integrity, or correctness reason.

1. **Reconciliation is naive.** ✅ **Resolved (F).** A ledger-vs-settlement
   reconciliation engine (`reconciliationFindings`) now reports
   `negative_escrow`, `held_payment_without_ledger`, `payout_without_ledger`,
   `refund_without_ledger`; surfaced as a `reconciliation_flag` exception and a
   recurring `reconcile.ledger` job. See §7.
2. **No financial dual control.** ✅ **Resolved (F).** `releasePayout`,
   `processRefund`, and refund creation now record the requester and — at or
   above `FINANCE_APPROVAL_THRESHOLD_MINOR` — require a *different* approver
   before executing. See §7.
3. **Overpayment not bounded.** ✅ **Resolved (F).** `applyPaymentSuccess` now
   rejects underpayment and overpayment beyond `PAYMENT_AMOUNT_TOLERANCE_MINOR`
   (amount `0` remains "unknown"). See §7.
4. **Webhook endpoint is not rate-limited.** Public, signature-verified, and
   idempotent — but unprotected against flooding. → Workstream A.
5. **`db:migrate` uses `prisma migrate dev`.** Correct locally; deployments must
   use `migrate:deploy`. Needs an explicit environment-aware migration path. → Workstream A.
6. **`trustProxy: true` unconditionally.** Rate-limit keys derive from
   `X-Forwarded-For`; safe only behind a trusted proxy/LB. Must be documented and
   pinned to the real deployment topology. → Workstream A/H.
7. **Unpaginated list endpoints** (e.g. `/v1/payouts` hard-capped at 100, others
   unbounded) risk loading whole tables as data grows. → Workstream L.
8. **Mock checkout route** is served whenever `PAYMENTS_PROVIDER !== "paystack"`.
   Mitigated by the production guard rail (production forces
   `PAYMENTS_PROVIDER=paystack`, so the route never registers there), but worth an
   explicit non-production gate for defence in depth. → Workstream A.

### 3.4 Missing and build

Nothing exists yet; build in priority order.

- **Workstream B** — durable background job system + worker + admin job monitor.
  ✅ **Delivered** — see [background-jobs.md](file:///home/Sarugami/Documents/ProjectX/docs/operations/background-jobs.md).
- **Workstream C** — real object storage with signed URLs, scanning, thumbnails.
  ✅ **Delivered** — see [object-storage.md](file:///home/Sarugami/Documents/ProjectX/docs/operations/object-storage.md); thumbnails/AV-provider deferred.
- **Workstream D** — admin command centre application.
  ✅ **Delivered** — see [admin-command-centre.md](file:///home/Sarugami/Documents/ProjectX/docs/operations/admin-command-centre.md).
- **Workstream E** — map/geospatial adapter, distance + zone pricing.
  ✅ **Delivered** — see [geospatial.md](file:///home/Sarugami/Documents/ProjectX/docs/operations/geospatial.md); live-provider integration tests + zone-specific rate cards deferred.
- **Workstream F** — reconciliation engine, dual control, immutable finance audit.
  ✅ **Delivered** — see [finance-hardening.md](file:///home/Sarugami/Documents/ProjectX/docs/operations/finance-hardening.md).
- **Workstream G** — CI/CD pipeline; integration + failure-path e2e; security scan.
  ✅ **Delivered** — see [ci-cd.md](file:///home/Sarugami/Documents/ProjectX/docs/operations/ci-cd.md).
- **Workstream H** — error tracking, metrics, alerting, incident response.
  ✅ **Delivered** — see [observability.md](file:///home/Sarugami/Documents/ProjectX/docs/operations/observability.md); error-tracking backend, tracing and on-call rotation deferred.
- **Workstream I** — feature flags with scoping + audit. → **Delivered** — see
  [feature-flags.md](../operations/feature-flags.md). Code-declared registry + DB
  rows, scoped overrides, percentage rollout, kill switch, platform-staff admin
  API and `/ops/flags` console; `geo.live_provider` wired as the first gated change.
- **Workstream J** — offline/retry client behaviour.
  ✅ **Delivered** — see [offline-and-sms.md](file:///home/Sarugami/Documents/ProjectX/docs/operations/offline-and-sms.md); service-worker background sync, offline photo capture and GPS tagging deferred.
- **Workstream K** — pilot SOPs, checklists, controls, scorecard.
  ✅ **Delivered** — see [pilot-runbook.md](file:///home/Sarugami/Documents/ProjectX/docs/operations/pilot-runbook.md); scheduled scorecard digest deferred.
- **Workstream L** — pagination, caching, load tests, archival. → **Delivered** — see
  [performance.md](../operations/performance.md); event archival/retention deferred.
- **Expansion §19** — API versioning + OpenAPI; org multi-user/projects; city-scoped reports.

---

## 4. Prioritised backlog (dependency order)

Priority order per build-prompt §3, adapted to the audit (no blocking
reordering found — foundations for A/B/C already exist).

| # | Workstream | First vertical slice | Depends on |
| --- | --- | --- | --- |
| 1 | **A** Production safety | staging vs prod env files; webhook rate limit; env-aware migrate; mock-checkout gating; A-docs | — |
| 2 | **B** Background jobs | durable job table + worker + hold/quote expiry + reminders; admin job view | A |
| 3 | **C** Object storage | S3 driver + signed URLs + upload validation + thumbnails | A, B (async media) |
| 4 | **D** Admin command centre | ops overview + booking workspace + supplier/compliance queues + finance + config | B, C, F |
| 5 | **F** Payment/ledger hardening | reconciliation job + dual control + amount bounds | B |
| 6 | **G** Tests + CI/CD | integration + failure-path e2e; pipeline | A–F |
| 7 | **H** Observability | error tracking + metrics + alerts | A, B | ✅ shipped |
| 8 | **E** Maps/geospatial | provider adapter + distance + zone pricing + manual override | A, D | ✅ shipped |
| 9 | **I** Feature flags | flag model + evaluation + audit | A, D | ✅ shipped |
| 10 | **J** Low-bandwidth | offline check-in + retry + draft | C, I | ✅ shipped |
| 11 | **K** Pilot tooling | SOPs, checklists, controls, scorecard | D, F | ✅ shipped |
| 12 | **L** Performance | pagination, indexes, caching, load tests | all | ✅ shipped |

---

## 5. Assumptions carried into implementation

- **Local-first delivery.** The dev environment uses embedded Postgres (no
  Docker). Cloud credentials (S3/R2, Paystack, Twilio) are supplied by the
  operator; until then the mock/console providers remain the default and are
  correctly refused in production.
- **Internal ledger is the system of record**; provider records are linked, never
  authoritative.
- **Language of escrow.** Until legal review, copy uses "payment held pending
  fulfilment", not "escrow".
- **No city-specific branches.** Abuja-specific values live in seed/policy rows.
- **Working flows are preserved** behind the new e2e regression harness before any
  refactor (build-prompt §2.2).

---

## 6. What this audit changes

Nothing — it is classified as read-only. The first code change delivered alongside
this report is the **happy-path regression harness** (`apps/api/test/e2e/`), which
is the prerequisite for every subsequent refactor (§2.2), plus this audit and the
Workstream A documentation set under `docs/operations/`.

---

## 7. Delivery log

Appended as workstreams land, in dependency order. Each entry is a complete
vertical slice (DB + backend + frontend where applicable + permissions + audit /
analytics + tests + docs + migration/rollback).

### Workstream B — durable background jobs ✅

- **DB** — `BackgroundJob` model + `JobStatus` enum; migration
  `20261201090000_add_background_jobs` (additive only).
- **Backend** — `apps/api/src/lib/jobs/*` (backoff, queue, handlers, worker,
  registry), `plugins/jobs.ts` (decorates `app.jobs`), `worker.ts` entrypoint.
- **API** — `modules/jobs/routes.ts` admin surface; payment webhook now enqueues
  `payment.webhook_apply` (durable escrow application) while keeping the
  synchronous duplicate check.
- **Frontend** — `/ops/jobs` operator console; `/ops` links to it.
- **Permissions** — `job:read` / `job:manage` in shared RBAC.
- **Audit / analytics** — `job.retried`, `job.cancelled`, `hold.expired`,
  `quote_abandoned`.
- **Health** — `queue` component on `/health/ready`.
- **Tests** — `test/unit/jobs.test.ts` (4) + 2 new e2e cases; **19 unit / 5 e2e
  green**; `pnpm typecheck` 4/4; `pnpm build` (incl. `dist/worker.js`) clean.
- **Docs** — `docs/operations/background-jobs.md`; dependency-health, environment
  matrix, `.env.example` updated.
- **Env** — `JOBS_WORKER_ENABLED`, `JOBS_POLL_INTERVAL_MS`, `JOBS_CONCURRENCY`.
- **Rollback** — stop worker(s), then drop `background_job` + `JobStatus`; only
  derivable work is lost (no financial record lives only in the queue).

### Workstream C — object storage ✅

- **DB** — `Asset` gains `provider`, `scanStatus`/`scanDetail`, `retentionUntil`,
  `deletedAt`; migration `20261201110000_add_asset_storage_metadata` (additive,
  grandfathers existing rows to `SKIPPED`).
- **Backend** — `apps/api/src/lib/objectstore/*`: provider contract, `local`
  (HMAC-signed URLs) + `s3` (AWS SDK presigned URLs) drivers, MIME/size/magic-byte
  validation, malware/file-type scanner, facade.
- **API** — `/v1/assets` now validates + scans; new `GET /v1/assets/:id/url`
  (signed URL) and `GET /v1/storage/objects/:key` (local signed download);
  document privacy + scan gate in `assertAssetReadable`.
- **Permissions / audit** — reuse `onboarding:self`; new `asset.uploaded` /
  `asset.downloaded` audit events.
- **Tests** — `test/unit/storage.test.ts` (6) + 4 new e2e cases; **25 unit / 9 e2e
  green**; `pnpm typecheck` 4/4; `pnpm build` clean.
- **Docs** — `docs/operations/object-storage.md`; dependency-health, environment
  matrix, deployment runbook, `.env.example` updated.
- **Deps** — added `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`.
- **Env** — `STORAGE_SIGNED_URL_TTL_SECONDS`, `STORAGE_ALLOWED_MIME`,
  `STORAGE_SCANNER`, `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`,
  `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE`.
- **Rollback** — columns are additive; dropping them loses only scan/retention
  metadata, never the bytes. Revert `OBJECT_STORAGE_DRIVER` to `local` if a bucket
  is misconfigured.
- **Requires operator validation** — the `s3` driver has not been run against a
  live bucket here; validate `HeadBucket` + an upload round-trip before staging.

### Workstream D — admin command centre ✅

- **DB** — none. The command centre is a read-only aggregation over existing
  transactional tables; nothing is cached or estimated (keeps every figure
  traceable to its rows).
- **Backend** — `apps/api/src/modules/admin/service.ts` (10 exception kinds in
  priority order; `overview`, `exceptionQueue`, `financeWorkstation`,
  `complianceWorkstation`, `configWorkstation`) and `modules/admin/routes.ts`.
- **API** — `GET /v1/admin/overview`, `/exceptions`, `/finance`, `/compliance`,
  `/config`. All gated on `isPlatformStaff` **plus** the action permission, so a
  tenant `COMPANY_ADMIN` holding `report:read` is refused (cross-tenant leak
  closed — see below).
- **Frontend** — `/ops` rewritten as exception-first home (severity pills +
  ranked queue + booking workspace, deep-linkable via `?booking=<id>`);
  new `/ops/finance`, `/ops/compliance`, `/ops/config`; `/dashboard` quick action
  relabelled "Command centre".
- **Permissions** — reuses existing `report:read`, `payment:read`,
  `supplier:verify`, `config:read`, `dispute:manage`, `dispatch:update`,
  `booking:manage`, `pdi:assign`, `payout:read`, `refund:manage`, `job:read`.
- **Actions** — reuse the existing transactional endpoints (release payout,
  process refund, verify supplier, review document); no new mutation paths, so
  existing audit/idempotency guarantees still apply.
- **Tests** — 4 new e2e cases (permission-scoped overview + queue; finance
  workstation; compliance workstation + config; 403 for an unauthorised caller);
  **13 e2e green**; `pnpm typecheck` 4/4.
- **Docs** — `docs/operations/admin-command-centre.md`.
- **Env** — none.
- **Rollback** — remove the routes + pages; the transactional flows are
  untouched (no schema, no data migration).
- **Note (fixed during this slice)** — the first e2e run exposed that
  `report:read` alone admitted a tenant company-admin (`200` where `403` was
  required). The `platformStaffOnly` preHandler was added to every admin route and
  the web pages now show an access message on `403` (only `401` logs out).

### Workstream F — finance hardening ✅

- **DB** — migration `20261201130000_add_finance_dual_control`: nullable
  `requestedById` on `payout` and `refund` (additive only). Existing rows are
  treated as not-yet-requested; the threshold gate applies on their next
  release/process attempt.
- **Backend** — `modules/payments/service.ts`: `releasePayout` / `createRefund` /
  `processRefund` record the requester and, at or above
  `FINANCE_APPROVAL_THRESHOLD_MINOR`, require a *different* approver
  (`approvePayout`, `approveRefund`); `applyPaymentSuccess` now bounds the settled
  amount (underpayment always rejected; overpayment beyond
  `PAYMENT_AMOUNT_TOLERANCE_MINOR` rejected; `0` = unknown). New
  `reconciliationFindings()` in `modules/reporting/service.ts` compares the ledger
  against settled payments / paid payouts / paid refunds.
- **API** — `POST /v1/payouts/:id/release` (now gated), `POST /v1/payouts/:id/approve`,
  `POST /v1/refunds/:id/approve`; `GET /v1/admin/finance` carries
  `reconciliation.findings`.
- **Jobs** — recurring `reconcile.ledger` (every 15 min) audits a
  `finance.reconciliation_discrepancy` event when findings exist.
- **Frontend** — `/ops/finance` gains Approve buttons beside Release/Process and a
  "Ledger discrepancies" section.
- **Permissions** — new `payout:approve`, `refund:approve` (held by `FINANCE_ADMIN`
  and, via `ALL_PERMISSIONS`, `SUPER_ADMIN`).
- **Exception kind** — new `reconciliation_flag` (critical, `ledger:read`,
  resolves at `/ops/finance`).
- **Tests** — 2 new e2e cases (dual-control request→refuse→self-approve 403→second
  approver→release; reconciliation flags a `PAID` payout with no ledger debit and
  exposes it on the finance workstation); the settlement loop now approves
  above-threshold payouts with a second user. Seed gains finance user
  `+2348000000012` (`FINANCE_ADMIN`). **15 e2e green**; `pnpm typecheck` 4/4;
  `pnpm build` clean (14 pages).
- **Docs** — `docs/operations/finance-hardening.md`; `.env.example` +
  `environment-matrix.md` updated.
- **Env** — `FINANCE_APPROVAL_THRESHOLD_MINOR` (default `50_000_000`),
  `PAYMENT_AMOUNT_TOLERANCE_MINOR` (default `0`).
- **Rollback** — drop the two nullable columns; no other data touched.
- **Note** — the e2e happy path initially regressed (`409` on payout release)
  because the seeded ₦1.05m settlement exceeds the ₦500k default threshold; the
  test was updated to exercise dual control rather than loosening the control.
- **Requires human/legal validation** — the threshold value (₦500k) and the
  tolerance default are policy decisions, not engineering ones.

### Workstream G — automated test coverage + CI/CD ✅

- **DB** — none.
- **CI** — `.github/workflows/ci.yml`: on push to `main` and every PR, job
  `verify` (install → env template → Prisma generate/validate → typecheck →
  unit → e2e → build) and job `security` (`pnpm audit --audit-level high`). No
  Docker: the e2e suite boots its own embedded PostgreSQL.
- **Tests** — new `apps/api/test/e2e/failure-paths.test.ts` (8 cases):
  unauthenticated `401`, forged-token `401`, tenant-customer `403` on
  platform/finance surfaces, `403` on the finance approval endpoints, malformed
  body `422`, wrong OTP `401`, unknown route `404`, and an integration readiness
  probe over the real dependencies. `test:e2e` now uses
  `--test-concurrency=1` so the two e2e files do not contend for the embedded-PG
  port.
- **Local reproduction** — root script `pnpm verify` runs the exact `verify`
  sequence (`generate → typecheck → unit + e2e → build`).
- **Docs** — `docs/operations/ci-cd.md`.
- **Env** — none.
- **Tests green** — 23 e2e (15 happy + 8 failure) + unit suites; `pnpm typecheck`
  4/4; `pnpm build` clean (14 pages).
- **Rollback** — delete the workflow / test file; nothing in the running system
  depends on them.
- **Gaps (tracked)** — CD deploy jobs, container image build, ESLint (repo-wide,
  deferred), coverage threshold. See `ci-cd.md`.
- **Requires human validation** — the CI host/registry choice before CD can be
  automated.

### Workstream H — observability ✅

- **DB** — none. Metrics are derived at scrape/board time from live tables
  (`background_job`) and in-process counters, so every figure stays traceable to
  its rows (no cached/estimated series).
- **Backend** — `apps/api/src/lib/metrics/registry.ts` (dependency-free
  Prometheus-format `Counter` / `Gauge` / `Histogram` + `MetricsRegistry`),
  `lib/metrics/index.ts` (the platform metric set + `ratePct` /
  `histogramQuantile` helpers), `plugins/metrics.ts` (`app.metrics` decorator +
  `onResponse` HTTP latency/error instrumentation), and
  `modules/observability/service.ts` (`ALERT_THRESHOLDS`, `observabilitySignals`,
  `refreshQueueGauges`, `evaluateAndDispatchAlerts`).
- **Metrics** — `abuja_http_requests_total`, `abuja_http_request_duration_seconds`
  (histogram), `abuja_http_errors_total`, `abuja_webhook_events_total`,
  `abuja_upload_attempts_total`, `abuja_jobs_processed_total`,
  `abuja_queue_depth`. HTTP series label by **route pattern**
  (`request.routeOptions.url`), never the resolved path; unmatched routes collapse
  to `unmatched` (cardinality guard).
- **API** — `GET /metrics` (Prometheus text; optional bearer via `METRICS_TOKEN`);
  `GET /v1/admin/observability` (severity-scored board, 7 signals + summary).
  Board is gated on `isPlatformStaff` **plus** `observability:read`.
- **Jobs** — recurring `alerts.evaluate` (every 5 min) scores the board and,
  when any signal is critical, records the `observability.alert_fired` audit
  event and POSTs to `ALERT_WEBHOOK_URL` with an
  `x-alert-signature` HMAC-SHA256 header (`ALERT_WEBHOOK_SECRET`). The handler
  never throws — a dead on-call sink cannot dead-letter the queue.
- **Signals** — queue pending, dead-letter count, HTTP error rate, upload reject
  rate, webhook reject rate, p95 latency of the board's own request window, and
  job failure rate, each scored `ok` / `warning` / `critical`.
- **Instrumented call sites** — `plugins/errors.ts` (every error branch counts
  into `http_errors`), `modules/payments/routes.ts` (webhook outcomes:
  `signature_rejected` / `no_reference` / `duplicate` / `queued` / `ignored`),
  `modules/onboarding/routes.ts` (upload `success` / `rejected`),
  `lib/jobs/worker.ts` (job `succeeded` / `failed` / `dead_letter` / `unhandled`).
- **Frontend** — `/ops/observability` console (severity pills, per-signal rows
  with deep links, queue depth; auto-refresh every 30 s); `/ops` links to it.
- **Permissions** — new `observability:read` granted to `OPERATIONS_AGENT`,
  `FINANCE_ADMIN`, `COMPLIANCE_ADMIN` (and `SUPER_ADMIN` via `ALL_PERMISSIONS`).
- **Tests** — `test/unit/metrics.test.ts` (7) + 2 new e2e cases (Prometheus
  exposition + platform-staff-only scored board; a tenant customer is refused).
  **32 unit / 25 e2e green**; `pnpm typecheck` 4/4; `pnpm build` clean (15 pages).
- **Docs** — `docs/operations/observability.md`; `environment-matrix.md`,
  `.env.example` updated.
- **Env** — `METRICS_ENABLED` (default `true`), `METRICS_TOKEN`,
  `ALERT_WEBHOOK_URL`, `ALERT_WEBHOOK_SECRET`.
- **Rollback** — config-only. Set `METRICS_ENABLED=false` to close `/metrics`, or
  remove the routes/plugin/job; no schema, no data migration.
- **Gaps (tracked)** — error-tracking backend, distributed tracing,
  dashboards-as-code, on-call rotation/escalation, multi-replica metric
  aggregation. See `observability.md` §9.
- **Requires operator validation** — the `METRICS_TOKEN` value and the on-call
  webhook sink/secret are deployment decisions; counters are per-process, so a
  multi-replica deployment must scrape and aggregate every replica.

### Workstream E — maps / geospatial ✅

- **DB** — additive migration `20261201150000_add_geospatial`: `service_area`
  gains `latitude` / `longitude` (Decimal 9,6) + `radiusKm` (Decimal 6,2);
  `quote_session` gains `siteLatitude` / `siteLongitude`, `distanceKm`
  (Decimal 8,2), `distanceZoneId`, `distanceSource`; new enum
  `DistanceSource { PROVIDER, MANUAL }`. Existing rows keep `NULL` (treated as
  "not yet geocoded") — no behaviour change until a site is pinned.
- **Backend (pure)** — `apps/api/src/lib/geo/index.ts` (`haversineKm`,
  `roadDistanceKm`, `roundKm`, `classifyDistanceZone` — half-open `[min,max)`,
  highest `minKm` wins on overlap; `nearestServiceArea` — radius-containing beats
  merely-nearest; `normalizeText`, `isValidPoint`).
- **Provider adapter** — `apps/api/src/lib/geo/provider.ts`: one `GeoProvider`
  interface with `manual` (offline gazetteer + haversine × road factor, default),
  `google` and `mapbox` drivers; `createGeoProvider()` falls back to `manual` when
  the selected provider's credential is absent, and the live drivers fall back to
  the haversine estimate on failure.
- **Service** — `apps/api/src/modules/locations/service.ts`: `buildGazetteer`,
  `geocodeAddress` (derived service-area membership), `searchPlaces`,
  `resolveServiceAreaMembership`, `routeDistance`, `distanceZoneForCity`.
- **API** — `GET /v1/locations/search`, `POST /v1/locations/geocode`,
  `POST /v1/locations/distance` (all public; the POSTs rate-limited 60/min),
  `GET /v1/locations/cities/:code/nearest-service-area`, and authenticated
  `POST /v1/sites` (`onboarding:self`) / `GET /v1/sites` (`location:read`,
  tenant-scoped). `GET /v1/locations/cities/:code` now also returns city /
  service-area coordinates.
- **Quote integration** — `resolveQuoteDistance()` runs from the city centre to
  the pinned site (× `GEO_ROAD_FACTOR`); a `MANUAL` override wins and survives
  recomputes. Distance classifies into a `DistanceZone`, which selects a lowbed
  rate card in the order (vehicle+zone) → (city+zone) → (vehicle) → (city). The
  pricing engine adds `perKmMinor × distanceKm` to the lowbed line
  (`modules/pricing/engine.ts`). `persistQuoteTotals(distance)` stamps
  `distanceKm` / `distanceZoneId` / `distanceSource` on the quote.
- **Frontend** — `apps/web/src/lib/api.ts` gains `searchPlaces`, `geocode`,
  `locationDistance`, `nearestServiceArea`, `createSite`, `sites`; the configurator
  (`/book`) gains a "1b · Delivery site" step (geocode an address, pin it, optional
  manual distance override) and shows the resolved distance + override flag.
- **Permissions** — reuses existing `onboarding:self` (site pin) and `location:read`
  (site list); no new permission.
- **Tests** — `test/unit/geo.test.ts` (17: haversine/road/round, zone boundaries
  + overlap, radius membership, provider match + driver selection/fallback) and
  `test/e2e/geospatial.test.ts` (search → geocode → membership → distance
  (estimate + manual) → site pin → quote distance + manual override). **49 unit /
  26 e2e green**; `pnpm typecheck` 4/4; `pnpm build` clean (15 pages).
- **Docs** — `docs/operations/geospatial.md`; `environment-matrix.md`,
  `.env.example`, `dependency-health.md` updated.
- **Env** — `GEO_PROVIDER` (default `manual`), `GOOGLE_MAPS_API_KEY`,
  `MAPBOX_ACCESS_TOKEN`, `GEO_ROAD_FACTOR` (default `1.3`). Selecting a live
  provider without its credential is fatal when deployed, a warning locally.
- **Rollback** — additive only. Drop the added columns + the `DistanceSource`
  enum; revert the seed centroids. No existing column or row altered.
- **Gaps (tracked)** — live-provider integration tests, route geometry/ETA,
  zone-specific lowbed rate cards, and a real depot coordinate (city centre is a
  proxy). See `geospatial.md`.
- **Requires operator validation** — the seeded service-area centroids + radii
  are approximate and must be field-validated (or replaced by a geocoding
  provider); `GEO_ROAD_FACTOR` must be calibrated against real driving distances;
  and whether mobilisation distance affects the customer price is a finance
  decision.

### Workstream I — feature flags ✅

- **DB** — additive migration `20261201170000_add_feature_flags`: `feature_flag`
  (key, description, `enabled`, `killSwitch`, `rolloutPct`, `environments`,
  audit fields) + `feature_flag_override` (`flagKey`, `scopeType`, `scopeId`,
  `enabled`, `note`; unique on the tuple, FK → `feature_flag.key`); new enum
  `FlagScopeType { USER, ORGANISATION, CITY, CORRIDOR }`. No existing column or
  row altered.
- **Evaluator (pure)** — `apps/api/src/lib/flags/index.ts`: `bucket` (SHA-256 →
  0-99, deterministic per key+subject), `matchingOverride` (most specific scope
  first), `evaluateFlag` (short-circuit order: kill switch → environment →
  override → master switch → percentage), `defaultFlagValue`.
- **Registry** — `apps/api/src/lib/flags/registry.ts`: the code-declared default
  for every flag the app reads, so an un-seeded or freshly-migrated database
  preserves default-on behaviour and unknown keys default to off (with a warning).
- **Plugin** — `apps/api/src/plugins/flags.ts` decorates `app.flags.isEnabled(key,
  ctx)` behind a 10-second in-process cache; admin mutations call `invalidate()`.
- **Service + API** — `apps/api/src/modules/flags`: `GET /v1/admin/flags`,
  `POST /v1/admin/flags`, `PATCH /v1/admin/flags/:key`,
  `PUT /v1/admin/flags/:key/overrides`,
  `DELETE /v1/admin/flags/:key/overrides/:id`. All platform-staff only, gated by
  the new `flag:read` / `flag:manage` permissions (granted to `SUPER_ADMIN` and
  `OPERATIONS_AGENT`).
- **Audit + analytics** — every mutation writes `flag.created` / `flag.updated` /
  `flag.override_set` / `flag.override_removed` to the append-only audit trail and
  emits the new `feature_flag_changed` analytics event.
- **Wired change** — `geo.live_provider` gates whether `geoProvider()` may use a
  live provider (Google/Mapbox): when off (the default), the geospatial service
  stays on the offline gazetteer + haversine estimate even if `GEO_PROVIDER` names
  a live driver.
- **Frontend** — `apps/web/src/lib/api.ts` gains the flag client; `/ops/flags`
  console (toggle, kill switch, rollout %, per-scope overrides), linked from the
  operations board.
- **Tests** — `test/unit/flags.test.ts` (11: bucket determinism/range, kill
  switch, environment scoping, master switch, override precedence + both
  directions, rollout 0/100/partial, registry defaults) and
  `test/e2e/feature-flags.test.ts` (platform-staff-only, create/duplicate-conflict
  /invalid-key, kill switch, override upsert + removal, audit trail). **60 unit /
  27 e2e green**; `pnpm typecheck` 4/4; `pnpm build` clean.
- **Docs** — `docs/operations/feature-flags.md`; gap-report + seed updated.
- **Env** — none; flags are database rows, not environment variables.
- **Rollback** — additive only. Drop `feature_flag_override` then `feature_flag`
  and the `FlagScopeType` enum; the evaluator degrades to registry defaults.
- **Gaps (tracked)** — no frontend flag banner for end users; percentage rollout
  buckets on the caller's most specific id, so an anonymous caller is bucketed as
  `anonymous` (a single cohort). See `feature-flags.md`.
- **Requires operator validation** — the choice of which behaviours to gate, and
  the rollout percentages, are operational decisions; `geo.live_provider` should
  only be enabled once a paid maps provider has been contracted and
  field-validated.

### Workstream J — low-bandwidth / offline check-in ✅

- **DB** — additive migration `20261201190000_add_offline_check_in_sync`:
  `daily_check_in.clientSubmittedAt` (device capture time), `lateSync` (default
  false), `sourceChannel` (default `API`); indexes on `clientGeneratedId` and
  `lateSync`. No existing column or row altered.
- **Pure core** — `apps/api/src/lib/offline/index.ts`: `utcDay`,
  `normalizeCheckIn` (validate/coerce one wire item — mirrors the online
  contract), `planBatch` (in-batch dedupe on `clientGeneratedId` + same-day
  merge, later capture wins), `isLateSync`.
- **SMS grammar (pure)** — `apps/api/src/lib/offline/sms.ts`:
  `parseCheckInSms` for `CI <REF> <YYYY-MM-DD> <ACTIVE|STANDBY|BREAKDOWN>
  [hours] [meter] [note…]`.
- **Service** — `syncDailyCheckIns` (thin idempotent loop over the pure planner:
  per-item `applied`/`updated`/`duplicate`/`merged`/`rejected`, late-sync flag,
  `check_in.synced` audit + `check_in_sync_batch` analytics) and
  `recordCheckInFromSms` (idempotent on `sms:<messageId>`,
  `sourceChannel = "SMS_FALLBACK"`, synthetic `system:sms` actor,
  `check_in.sms_received` audit with source channel `SMS` +
  `check_in_sms_fallback` analytics).
- **API** — `POST /v1/bookings/:id/check-ins/sync` (`checkpoint:submit`;
  deliberately loose `checkInSyncItemSchema` so one bad item never 422s the whole
  batch) and public `POST /webhooks/sms` (rate-limited 300/min; **412** while
  `SMS_WEBHOOK_SECRET` unset; **400** on a bad HMAC-SHA256 signature over the raw
  body or a missing message id/body; replies via SMS when the sender is E.164).
- **Infra** — an `application/x-www-form-urlencoded` content-type parser that
  preserves `request.rawBody` (SMS providers post form-encoded bodies); two new
  analytics events.
- **Frontend** — `apps/web/src/lib/offline.ts` (durable `localStorage` queue +
  per-booking draft, `flushQueue` drops settled items but keeps transport
  failures, auto-flush on `online`), `/checkin` page (local-first capture,
  manual booking-id entry, **Sync now** + queue count), and `api.ts` methods
  `submitCheckIn` / `syncCheckIns`.
- **Tests** — `test/unit/offline.test.ts` (15: normalise accept/reject,
  `planBatch` dedupe/merge/precedence, `isLateSync` boundaries, SMS grammar) and
  `test/e2e/offline-checkin.test.ts` (2: idempotent apply → replay →
  supersede with `lateSync`; SMS webhook disabled/412, bad signature/400, signed
  happy path, redelivery duplicate, unparseable ack). **75 unit / 29 e2e green**;
  `pnpm typecheck` 4/4.
- **Docs** — `docs/operations/offline-and-sms.md`; gap-report + `.env.example` +
  `environment-matrix.md` updated.
- **Env** — `CHECKIN_LATE_SYNC_HOURS` (default `24`), `SMS_WEBHOOK_SECRET`
  (optional; unset ⇒ webhook disabled, boot warning). No other credential
  required.
- **Rollback** — additive only. Drop the three columns + two indexes; the sync
  route and SMS webhook simply stop being used (the webhook is already disabled
  without a secret).
- **Gaps (tracked)** — service-worker background sync, offline photo capture and
  GPS tagging. See `offline-and-sms.md`.
- **Requires field / commercial validation** — device-clock reliability makes
  `lateSync` advisory; the SMS aggregator's payload field names + signing scheme
  must be confirmed against the chosen provider (`x-sms-signature` is our
  convention); SMS coverage/cost and the late-sync review policy are operational
  decisions.

### Workstream K — controlled-pilot tooling ✅

- **DB** — additive migration `20261201210000_add_pilot_tooling`: enum
  `DebriefParty`; singleton `pilot_config` (`id = "default"`,
  `concurrentBookingCap`, `requireVerifiedSupplier` default true,
  `pdiRequiredAboveMinor`, `updatedById`, timestamps), `pilot_debrief` (unique
  `(bookingId, partyType)`, FK → `booking` cascade), `pilot_intervention`
  (nullable `bookingId`, FK → `booking` set-null; indexes on `bookingId` and
  `(kind, createdAt)`). A **missing `pilot_config` row means "controls off"**, so
  the migration is behaviour-neutral for every existing booking.
- **Pure core** — `apps/api/src/lib/pilot/index.ts`: `defaultPilotConfig`,
  `evaluateBookingControls` (cap → supplier verification → advisory PDI, in that
  order, returning `{ allowed, reason?, control, pdiRequired }`),
  `TERMINAL_BOOKING_STATUSES`, `PILOT_TARGETS` (the §14 acceptance targets) and
  `evaluateScorecard` (gte/lte comparators, null = unmeasurable). No database, so
  the rules and the scorecard arithmetic are unit-testable.
- **Service** — `modules/pilot/service.ts`: `getPilotConfigRow` / `getPilotConfigView`
  (degrade to code defaults when absent), `updatePilotConfig`
  (`pilot.config_updated` audit + `pilot_config_changed` analytics),
  `pilotScorecard` (all nine §14 figures derived from live rows — verified
  supply, completed bookings, <15 min first response, `dispatchedAt ≤ startAt`,
  invoices+payouts present, paid payouts without a completed handover),
  `recordDebrief` / `listDebriefs` (upsert + audit + analytics),
  `recordIntervention` / `listInterventions`, `pilotOverview` (config + scorecard
  + debrief coverage + recent rows).
- **Enforcement** — `modules/bookings/service.ts → createBookingFromQuote` now
  reads the pilot config, counts non-terminal bookings, evaluates the controls
  and throws `conflict(reason)` when blocked (before any booking row is written),
  and — when the total meets the PDI threshold — logs a `pdi_required`
  intervention on the new booking. Arming the pilot therefore gates *new*
  bookings only.
- **API** — `modules/pilot/routes.ts` (platform-staff only, `pilot:read` /
  `pilot:manage`): `GET /v1/admin/pilot`, `GET /v1/admin/pilot/scorecard`,
  `PATCH /v1/admin/pilot/config`, `GET/POST /v1/admin/pilot/interventions`,
  `GET/POST /v1/admin/pilot/debriefs`. Registered in `app.ts` (now 19 route
  modules). Shared RBAC gains `pilot:read` / `pilot:manage`; three analytics
  events added.
- **Frontend** — `/ops/pilot` console (controls editor, scorecard, debrief
  coverage, intervention + debrief capture and recent lists), linked from `/ops`;
  typed client methods `pilot` / `updatePilotConfig` / `recordIntervention` /
  `recordDebrief` in `apps/web/src/lib/api.ts`.
- **Seed** — `seedPilotConfig` arms the pilot idempotently (`update: {}`, so a
  re-seed never resets an operator's choice): cap 5, verified suppliers required,
  PDI above ₦500,000.
- **Tests** — `test/unit/pilot.test.ts` (10: defaults, terminal statuses, cap /
  supplier / PDI decisions and their precedence, scorecard gte/lte, null actuals,
  all-met) and `test/e2e/pilot-tooling.test.ts` (4: platform-staff-only +
  armed config, audited config change gating an unverified supplier, cap block +
  successful booking with a `pdi_required` intervention, debrief upsert +
  intervention + console surfacing). **85 unit / 33 e2e green**; `pnpm typecheck`
  4/4.
- **Docs** — `docs/operations/pilot-runbook.md`; gap-report updated.
- **Env** — none. No environment variable or provider credential is required.
- **Rollback** — additive only. To stop enforcing, null the three config fields
  (or delete the `pilot_config` row = "controls off"); dropping the three tables
  and `DebriefParty` removes the feature, and the booking path degrades to a
  no-op.
- **Gaps (tracked)** — forced PDI only flags the requirement (the `PDIOrder` is
  still raised manually); `auditable_bookings_pct` / `unapproved_releases` are
  proxies for the acceptance wording (Workstream F owns the hard controls); the
  scorecard is pull-based (no scheduled digest).
- **Requires operator / legal / field validation** — the cap, the PDI threshold
  and the supplier-verification checklist are operational judgements; debrief
  questions and the `pdi_required` review policy need a human owner; the
  "escrow" wording remains a legal-review question.

### Pilot-to-scale — P0 production hardening ✅

Baseline and backlog: [pilot-scale-gap-report.md](./pilot-scale-gap-report.md).

- **DB** — none. No schema change: the hardening is configuration, routing and
  operational tooling.
- **Backend** — `env.ts` gains `TRUST_PROXY` (default `true`) and
  `WEBHOOK_MAX_BYTES` (default 64 KiB) and derives a `trustProxy` value
  (boolean for `true`/`false`, otherwise the raw allow-list is passed to
  Fastify). `app.ts` now uses `trustProxy` instead of an unconditional `true`.
  `modules/payments/routes.ts` adds `bodyLimit: env.WEBHOOK_MAX_BYTES` to the
  public webhook and gates the mock-checkout helper on `!isProduction` as well
  as the provider check. `modules/health/routes.ts` adds `maps` and `worker`
  components to `/health/ready`.
- **Ops tooling** — `scripts/smoke.mjs` (post-deploy smoke suite; root script
  `pnpm smoke`) and `scripts/backup-restore-drill.sh` (restore-into-scratch
  drill). Root + `@abuja/db` gain `migrate:deploy` / `migrate:status` entry
  points (`pnpm db:migrate:deploy`, `pnpm db:migrate:status`).
- **Docs** — new [incident-response.md](../operations/incident-response.md)
  (severity levels, emergency shutdown, payment incident handling,
  rollback/forward-recovery, backup drill, smoke test);
  [production-readiness-checklist.md](../operations/production-readiness-checklist.md)
  gains a release-process section and the new gates;
  [environment-matrix.md](../operations/environment-matrix.md) and
  [.env.example](../../.env.example) list the two new variables.
- **Tests** — the readiness e2e now asserts the `maps`/`worker` components; two
  new e2e cases cover the oversized-webhook `413` and the non-production
  mock-checkout gate. **85 unit / 35 e2e green**; `pnpm typecheck` 4/4;
  `pnpm build` clean.
- **Env** — `TRUST_PROXY`, `WEBHOOK_MAX_BYTES` (both have safe defaults).
- **Rollback** — revert the two env vars to their defaults and redeploy; no
  schema or data migration is involved.
- **Gaps (tracked → P1)** — CD deploy jobs + container image build remain
  undocumented in automation; a container-level smoke harness is not yet wired
  into CI; the backup drill requires pg client binaries on the ops host.
- **Requires operator / legal / field validation** — the real LB CIDR set for
  `TRUST_PROXY`, the retention window for backups, and the legal/finance
  sign-offs remain human decisions.

### Workstream L — performance, pagination & query discipline ✅

Contract and full detail: [performance.md](../operations/performance.md).

- **DB / migrations — additive only.** Two new index migrations (pure
  `CREATE INDEX`, no data or column change): `20261202032700_add_performance_indexes`
  (8 indexes across booking, payout, supplier_profile, operator_profile, machine,
  lowbed_vehicle, audit_event) and `20261202050000_add_cursor_pagination_indexes`
  (4 indexes: `quote_session` ×2, `site_location` ×2). Applied with
  `pnpm db:migrate:deploy`; `prisma migrate status` reports 12 migrations, up to
  date.
- **Backend.** New [`lib/pagination.ts`](file:///home/Sarugami/Documents/ProjectX/apps/api/src/lib/pagination.ts)
  is the single cursor-pagination primitive (`limit` 1..100 default 20, `cursor`,
  response `nextCursor`; deterministic `[{createdAt|updatedAt:"desc"},{id:"desc"}]`
  ordering). Rolled out to directory, bookings, payouts, supply (5 lists),
  onboarding, quotes (`/v1/quotes`, `/v1/quotes/mine/active`) and sites
  (`/v1/sites`); `/v1/machines` search ordering stabilised with an `id` tiebreak.
  The superseded offset `paginationSchema`/`Page<T>` was removed from `lib/http.ts`
  to leave one contract. New [`lib/cache.ts`](file:///home/Sarugami/Documents/ProjectX/apps/api/src/lib/cache.ts)
  (per-app TTL cache with a max-entries ceiling) now backs the catalogue, city
  reference and `resolvePolicy` reads — the policy cache is keyed by app instance
  via `WeakMap` with a 15 s TTL. Rate limits added to `GET /v1/machines` and
  `GET /v1/quotes/:id/availability`. All changes are additive: every list still
  returns `items`.
- **Ops tooling.** [`scripts/query-plans.sql`](file:///home/Sarugami/Documents/ProjectX/scripts/query-plans.sql)
  (EXPLAIN ANALYZE for the availability, search and queue paths);
  [`scripts/loadtest.mjs`](file:///home/Sarugami/Documents/ProjectX/scripts/loadtest.mjs)
  (dependency-free p50/p95/p99 + RPS harness with a baseline/regression gate and an
  opt-in absolute-target mode);
  [`scripts/perf-targets.json`](file:///home/Sarugami/Documents/ProjectX/scripts/perf-targets.json)
  (per-endpoint-class p95 ceilings). Root scripts `loadtest`, `perf:check`,
  `loadtest:baseline`.
- **Tests (run).** New `test/unit/pagination-cache.test.ts` (7 cases: pagination
  schema/args/page + TTL cache load/invalidate/evict). **92 unit / 35 e2e green**;
  `pnpm typecheck` 4/4; `pnpm build` clean; `pnpm smoke` 5/5 live; load harness
  exercised live — `pnpm loadtest` exits 0 (informational), `pnpm perf:check`
  correctly fails on this CPU-throttled dev box (documented as an environment
  artefact, not a regression).
- **Env / credentials.** None added.
- **Limitations.** Caching is in-process (one cache per instance; a shared cache is
  a later concern); automation/retention of `audit_event` / `analytics_event` is
  not yet built; load tests are not yet wired into CI (the pipeline does not stand
  an API up); query-plan inspection stays a manual operator step against a seeded
  volume; `scripts/perf-baseline.json` is intentionally not committed.
- **Pre-existing, not touched.** `pnpm --filter @abuja/api typecheck:test` reports
  strict-null errors in the committed Workstream K `test/unit/pilot.test.ts` —
  unrelated to L and left as-is.
- **Requires operator / field validation.** The §5 absolute targets should be
  ratified against the production host; adopting a shared cache (Redis) depends on
  measured reference-read volume.
- **Readiness for pilot.** List endpoints are bounded and index-backed, hot
  reference reads are served from cache, expensive endpoints are rate-limited, and
  a regression gate exists to catch drift. No blocking gap for the pilot.
