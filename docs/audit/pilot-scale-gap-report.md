# Pilot-to-Scale Baseline & P0/P1/P2 Gap Report

> Basis: read-only inspection of the repository at commit `1d5aa83` (`main`) plus
> a live run of the verification suite. This report is the required starting
> artefact for the pilot-to-scale stage. It is not a substitute for reading the
> code; every claim below was checked against the tree.

---

## 1. Baseline

### 1.1 Repository state

| Item | Value |
| --- | --- |
| Branch | `main` |
| HEAD | `1d5aa837953eb8d0ffbc9a5a652a8376db13b125` — "feat: add flags, geospatial, check-in, pilot tooling" |
| Working tree | clean (`git status --porcelain` empty) |
| Migrations | 10 (`20261130164921_init` … `20261201210000_add_pilot_tooling`) |
| Backend route modules | 19 (registered in `apps/api/src/app.ts`) |
| Web routes | 16 (`book`, `checkin`, `confirm/[token]`, `dashboard`, `directory`, `login`, `ops` + 7 `ops/*`, `partners`, `/`) |
| Node / pnpm | Node 26.13.1 (engine ≥22) · pnpm 12.21.0 |

### 1.2 Verification suite (run for this report)

| Command | Result |
| --- | --- |
| `pnpm generate` | Prisma Client v6.19.3 generated |
| `pnpm typecheck` | **4/4 packages pass** |
| `pnpm --filter @abuja/api test:unit` | **85/85 pass** (11 suites) |
| `pnpm --filter @abuja/api test:e2e` | **33/33 pass** (6 files, own embedded Postgres) |
| `pnpm build` | clean — API (tsup, incl. `dist/worker.js`) + web (Next.js, 18 static/dynamic routes) |

### 1.3 Environment configuration

Contract lives in `apps/api/src/env.ts` (zod). It already implements Workstream A
guard rails: production is **fatal** on placeholder `JWT_SECRET`, `OTP_DEV_ECHO`,
localhost CORS, non-HTTPS public URL, `PAYMENTS_PROVIDER=mock`,
`NOTIFICATIONS_PROVIDER=console`, `OBJECT_STORAGE_DRIVER=local`, and missing
credentials for any provider selected (`paystack`, `twilio`, `s3`, `google`,
`mapbox`). Template: [.env.example](../../.env.example);
matrix: [environment-matrix.md](../operations/environment-matrix.md).

| Profile | Selected via |
| --- | --- |
| local | `APP_ENV=local` (default) |
| staging | `APP_ENV=staging` |
| production | `APP_ENV=production` or `NODE_ENV=production` |

### 1.4 Migration status

`packages/db` exposes `migrate` (`prisma migrate dev`), `migrate:deploy`
(`prisma migrate deploy`), `reset`, `seed`, `db:start`. **Gap:** the root
`package.json` exposes only the *development* command (`pnpm db:migrate`) — there
is no root-level deploy/status entry point, and no documented rollback procedure.

### 1.5 Production-readiness checks

[docs/operations/production-readiness-checklist.md](../operations/production-readiness-checklist.md)
exists and is thorough. [docs/operations/ci-cd.md](../operations/ci-cd.md) documents
CI (verify + security jobs) and notes CD deploy jobs are **not yet automated**.

### 1.6 Incomplete work carried from the prior audit

Unchanged from [gap-report.md](./gap-report.md) §7: Workstream **L** (performance)
and **Expansion §19** (API versioning/OpenAPI) are not started; tracked deferrals
in C/E/H/J/K/G remain (thumbnails, live-provider geo tests, error-tracking backend,
service-worker sync, scheduled scorecard digest, CD jobs).

### 1.7 Provider adapters and their test/mocking status

| Adapter | Drivers | Default | Tested |
| --- | --- | --- | --- |
| Payments | `mock`, `paystack` | `mock` | mock covered e2e; paystack signature path covered e2e; **no sandbox round-trip** |
| Notifications | `console`, `twilio` | `console` | console covered e2e; **no sandbox delivery** |
| Object storage | `local`, `s3` | `local` | local + signed URL covered e2e; **s3 never run against a live bucket** |
| Geospatial | `manual`, `google`, `mapbox` | `manual` | manual unit+e2e; **live providers not integration-tested** |
| SMS fallback | signed webhook | disabled w/o secret | covered e2e (412/400/happy/dup) |

**Gap:** every live adapter is wired and guarded at boot but has no
sandbox-credential integration test.

### 1.8 Admin workflows and manual fallbacks

Exception-first command centre (`/ops` + finance/compliance/config/jobs/flags/
observability/pilot), permission-scoped, platform-staff only. Manual finance
controls (dual-control release/refund), supplier verification queue, PDI
assignment, job retry/cancel, flag kill-switch, pilot config. Manual fallbacks
documented in the corresponding `docs/operations/*` runbooks.

### 1.9 Analytics events and KPI calculations

Analytics catalogue in `packages/shared/src/analytics.ts`; audit via
`AuditEvent`. KPI/scorecard calculations: reporting module (`modules/reporting`)
and pilot scorecard (`lib/pilot`). All figures derive from transactional rows (no
cached series). **Gap:** no booking-level contribution-margin / unit-economics
report (Workstream 6).

### 1.10 Documentation and runbooks

16 files under `docs/operations/` (deployment, backup-and-restore, secrets,
observability, finance-hardening, feature-flags, geospatial, object-storage,
offline-and-sms, pilot-runbook, admin-command-centre, background-jobs,
ci-cd, dependency-health, environment-matrix, production-readiness-checklist).
**Gap:** no standalone incident-response guide, no rollback/recovery runbook, no
post-deploy smoke-test suite.

---

## 2. Prioritised backlog

### P0 — before real money or live pilot

| # | Item | Current state | Action |
| --- | --- | --- | --- |
| P0-1 | Environment-aware DB deployment migration path | `migrate:deploy` exists in `@abuja/db`; no root script; no rollback doc | expose `db:migrate:deploy` + `db:migrate:status`; document forward-recovery |
| P0-2 | Webhook rate limiting + abuse controls | 600/min rate limit present | add payload-size limit; document replay window |
| P0-3 | `trustProxy` for real topology | hard-coded `true` | drive from `TRUST_PROXY` env; document LB requirement |
| P0-4 | Production gate for mock checkout | gated only on `PAYMENTS_PROVIDER!==paystack` | also refuse when deployed |
| P0-5 | Env-var review / fail-safe | Workstream A complete | audit list; keep fatal-in-prod behaviour |
| P0-6 | Backup & restore verification | `backup-and-restore.md` exists | add runnable drill script + record procedure |
| P0-7 | Secure production object storage | s3 driver present, untested | documented checklist; sandbox validation (ops) |
| P0-8 | Payment/notification provider verification | adapters guarded, untested | sandbox validation (ops) |
| P0-9 | Secrets / access / sensitive-doc audit | redaction + private docs present | documented audit + tests |
| P0-10 | Legal & finance sign-offs | n/a | captured as operational blockers |
| P0-11 | Dependency health (maps, worker) | db/storage/payments/notify/queue covered | add maps + worker components |
| P0-12 | Incident severity / shutdown / rollback docs | scattered | add incident-response + rollback runbook |
| P0-13 | Pre-deploy checklist + post-deploy smoke suite | checklist exists; no smoke suite | add smoke-test script |

### P1 — during pilot preparation

Pagination on every list endpoint · indexes from query plans · load tests
(search/quote/availability/hold/webhook/jobs/admin) · safe catalogue/config
caching · error-tracking backend · tracing/correlation across API+worker ·
sandbox provider integration tests · real service-area/depot coordinates ·
zone-specific lowbed rate cards · route geometry/ETA · automatic forced-PDI order
creation · scheduled scorecard digest · CI/CD deploy jobs + container image.

### P2 — only when pilot evidence justifies

Service-worker background sync · offline photo capture + GPS tagging · API
versioning + OpenAPI publication · multi-user org projects/approvals ·
city-scoped reporting + marketplace analytics · further partner automation.

---

## 3. What this milestone delivers

P0 only (P1/P2 follow on their own evidence). Changes are recorded in
[gap-report.md](./gap-report.md) §7 as a new delivery-log entry.
