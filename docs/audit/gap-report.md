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
| Geospatial | city/site lat·lng columns exist, unused | address search, geocode, pin, distance, service-area membership, zone/lowbed pricing, provider adapter + manual override (E) |
| Reconciliation | report view only; "discrepancy" = negative escrow balance | scheduled reconciliation job, provider-vs-ledger comparison, exception queue (B/F) — **shipped (see §7)** |
| Payouts/refunds | single-control release; approval fields exist but unused | approval thresholds + dual control for large refunds / manual releases / payout overrides (F) — **shipped (see §7)** |
| Observability | structured logs only | error tracking, metrics (queue depth, webhook health, upload failures, latency), dashboards, alerting, severity/on-call (H) |
| Feature flags | none | env/org/corridor/percentage flags with audit + emergency disable (I) |
| Low-bandwidth | `syncState` + `clientGeneratedId` columns exist | offline client, save-and-retry, draft persistence, idempotent sync, SMS fallback (J) |
| Pilot tooling | none | SOPs, checklists, support scripts, intake form, scorecard, pilot controls (K) |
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
- **Workstream F** — reconciliation engine, dual control, immutable finance audit.
  ✅ **Delivered** — see [finance-hardening.md](file:///home/Sarugami/Documents/ProjectX/docs/operations/finance-hardening.md).
- **Workstream G** — CI/CD pipeline; integration + failure-path e2e; security scan.
  ✅ **Delivered** — see [ci-cd.md](file:///home/Sarugami/Documents/ProjectX/docs/operations/ci-cd.md).
- **Workstream H** — error tracking, metrics, alerting, incident response.
- **Workstream I** — feature flags with scoping + audit.
- **Workstream J** — offline/retry client behaviour.
- **Workstream K** — pilot SOPs, checklists, controls, scorecard.
- **Workstream L** — pagination, caching, load tests, archival.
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
| 7 | **H** Observability | error tracking + metrics + alerts | A, B |
| 8 | **E** Maps/geospatial | provider adapter + distance + zone pricing + manual override | A, D |
| 9 | **I** Feature flags | flag model + evaluation + audit | A, D |
| 10 | **J** Low-bandwidth | offline check-in + retry + draft | C, I |
| 11 | **K** Pilot tooling | SOPs, checklists, controls, scorecard | D, F |
| 12 | **L** Performance | pagination, indexes, caching, load tests | all |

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
