# Abuja Heavy Machinery & Mobilisation Platform — Official Guidebook

| Field                   | Value                                                                                                                                                                                        |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Document**            | `docs/operations/abuja-platform-official-guidebook.md` (canonical operations guidebook)                                                                                                      |
| **Version**             | 1.0.0                                                                                                                                                                                        |
| **Last-updated commit** | `ae9c87f82065c6d959a4f12613d35c3f229caefc` (`main`)                                                                                                                                          |
| **Last-updated date**   | 2026-12-04                                                                                                                                                                                   |
| **Baseline tag**        | `pilot-baseline-2026-12-02` (12 commits behind the last-updated commit)                                                                                                                      |
| **Migrations**          | 15 total, 0 pending at the last-updated commit                                                                                                                                               |
| **Intended audience**   | The owner/operator of the platform, operations staff (ops agents, compliance reviewers, finance admins, PDI reviewers), the deployment administrator, and the engineer maintaining the code. |

> **This is the authoritative document for running, configuring, deploying, testing, troubleshooting and administering** ***this*** **application.** Every command, route, environment variable, migration and page below is derived from the current repository (root and workspace `package.json` files, `apps/api/src/env.ts`, `.env.example`, `apps/api/src/modules/**/routes.ts`, `apps/web/src/app/**`, `packages/shared/src/rbac.ts`, and the topic documents under `docs/operations/`). Where a step requires an external provider account or a human decision, it is labelled **EXTERNAL ACTION**. Nothing here should require an internet search to use.

***

## Table of contents

***

## 1. Scope and non-goals

**In scope of this application (code):** the modular-monolith API, the Next.js web application, the PostgreSQL schema and migrations, the durable background-job worker, object storage, payment/notification/geospatial provider adapters, RBAC, audit/analytics, the booking state machine, the PDI workflow, finance/payouts/reconciliation, and the pilot controls and scorecard.

**Non-goals (out of scope of this guidebook and of the code):**

**Design rule:** the code is *ready to be configured*; the operator *configures and activates* it. Application readiness and provider-account readiness are deliberately separate (see §7 of the readiness report produced alongside this guidebook).

***

## 2. Environment distinctions

The platform separates the **deployment profile** (`APP_ENV`) from the Node runtime mode (`NODE_ENV`). This lets a staging build run optimised code while remaining clearly "not live". A third, orthogonal switch (`APP_MODE`) selects a temporary, explicitly-labelled demo behaviour that can **never** be combined with production.

| Setting                  | local                                          | staging                | pilot production       |
| ------------------------ | ---------------------------------------------- | ---------------------- | ---------------------- |
| `APP_ENV`                | `local`                                        | `staging`              | `production`           |
| `NODE_ENV`               | `development`                                  | `production`           | `production`           |
| `APP_MODE`               | `standard` (or `presentation`)                 | `standard`             | `standard` only        |
| `DATABASE_URL`           | embedded Postgres, port `5433`, db `abuja_mvp` | managed Postgres       | managed Postgres (HA)  |
| `OBJECT_STORAGE_DRIVER`  | `local`                                        | `s3`                   | `s3`                   |
| `PAYMENTS_PROVIDER`      | `mock`                                         | `paystack` (test keys) | `paystack` (live keys) |
| `NOTIFICATIONS_PROVIDER` | `console`                                      | `twilio` (sandbox)     | `twilio` (live)        |
| `GEO_PROVIDER`           | `manual` (offline)                             | `manual` or live       | `manual` or live       |
| `OTP_DEV_ECHO`           | `true`                                         | `false`                | `false`                |
| `METRICS_TOKEN`          | unset (open `/metrics`)                        | set                    | set                    |

`isProduction = APP_ENV === "production" || NODE_ENV === "production"`; `isStaging = APP_ENV === "staging"`; `isDeployed = isProduction || isStaging`. In **production** every configuration problem is fatal; in **staging** provider-credential gaps are fatal but cosmetic drift is a warning; on a **local** machine everything is a warning so development stays easy. Full matrix: `docs/operations/environment-matrix.md`.

**Presentation Mode** (`APP_MODE=presentation`) is a temporary, clearly-labelled demo capability for showing the platform without a live S3 bucket, AWS credentials, real KYC uploads, live payments or live messaging. It is off by default (a missing `APP_MODE` resolves to `standard`), it forces synthetic storage/payment/notification adapters, and the API **refuses to boot** it in production. Run book and safe example config: `docs/operations/presentation-mode.md`.

***

## 3. Real-KYC warning

> **Real KYC, real identity numbers, real bank details, and real customer payment details must never be collected in local development.** Local development runs `OBJECT_STORAGE_DRIVER=local` (a plain directory on disk), `PAYMENTS_PROVIDER=mock`, `NOTIFICATIONS_PROVIDER=console`, and `OTP_DEV_ECHO=true`. These modes exist only for development and automated tests. Real participant documents may only be collected once the deployment is running the intended profile with private S3-compatible storage and the `pnpm storage:check` probe passing (see §F).

***

## 4. How to read responsibility labels

Throughout this guidebook:

***

## A. Architecture and repository map

**Monorepo (pnpm workspaces).** `packageManager: pnpm@12.21.0`, `engines.node >= 22`.

```
abuja-machinery-platform/
├─ apps/
│  ├─ api/        Fastify 5 modular monolith (buildApp() factory) + worker
│  └─ web/        Next.js 15 app-router front end
├─ packages/
│  ├─ db/         Prisma 6 schema, migrations, seed
│  └─ shared/     Shared types, RBAC, errors, money helpers
├─ docs/          Topic documentation (see docs/operations/)
├─ scripts/       smoke.mjs, loadtest.mjs
└─ .github/workflows/  ci.yml, cd.yml
```

**Web application** (`apps/web`): Next.js 15, React 19, app-router. 22 routes (see §I and §H). Talks to the API through the single build-time variable `NEXT_PUBLIC_API_URL` (defined in `apps/web/src/lib/api.ts`, fallback `http://localhost:4000`). Tokens are held in browser `localStorage` under `abuja.accessToken` / `abuja.refreshToken`. No other `NEXT_PUBLIC_*` variable exists; **no storage or server secret is ever exposed to the web app**.

**API application** (`apps/api`): Fastify 5, 20 modules under `apps/api/src/modules/` (admin, audit, bookings, catalogue, directory, flags, health, identity, jobs, locations, machines, observability, onboarding, operations, payments, pilot, pricing, quotes, reporting, supply), registered in `apps/api/src/app.ts`. The `pricing` module exposes no routes (engine only). The API bundle boot guard (`scripts/check-bundle.mjs`, run by `test:bundle`) imports the built bundle and asserts the app constructs without binding a port.

**Database and Prisma** (`packages/db`): PostgreSQL (18.7). Money is stored in **BigInt minor units** (kobo). 15 migrations, forward-only (see §C).

**Background worker and durable jobs**: a database-backed queue (`background_job` table). Recurring jobs include `sweep.hold_expiry`, `sweep.quote_expiry`, `sweep.booking_reminders`, `sweep.notification_retry`, `reconcile.ledger`, `alerts.evaluate`, `sweep.document_expiry`, `digest.pilot_scorecard`. Runs in-process by default; can run as a dedicated process. See `docs/operations/background-jobs.md`.

**Shared package** (`packages/shared`): RBAC role/permission definitions (`packages/shared/src/rbac.ts`), typed error helpers, money helpers.

**Object storage**: `apps/api/src/lib/objectstore/` — a `StorageProvider` contract (`put/get/delete/signedUrl/check`) with a `local` driver (dev) and an `s3` driver (any S3-compatible bucket). Business code calls the facade in `index.ts` (`getProvider`, `persistUpload`, `readUpload`, `deleteUpload`, `createSignedUrl`, `checkStorage`). See §F.

**Payment integration**: `apps/api/src/integrations/payments/` with `mock` and `paystack` providers; webhook at `POST /webhooks/paystack`.

**Notification integration**: `apps/api/src/integrations/notifications/` with `console` and `twilio` providers; inbound SMS webhook at `POST /webhooks/sms`.

**Geospatial integration**: `apps/api/src/lib/geo/` with `manual` (offline gazetteer + haversine × `GEO_ROAD_FACTOR`), `google` and `mapbox` providers. Default is `manual`.

**Authentication and RBAC**: phone-based OTP (`POST /auth/request-otp`, `POST /auth/verify-otp`), JWT access tokens + rotating refresh tokens. Roles (10): `SUPER_ADMIN`, `OPERATIONS_AGENT`, `FINANCE_ADMIN`, `COMPLIANCE_ADMIN`, `COMPANY_ADMIN`, `CUSTOMER`, `MACHINE_OWNER`, `OPERATOR`, `LOWBED_PROVIDER`, `PDI_TECHNICIAN`. \~60 permissions. Platform staff roles operate across tenants; everyone else is scoped to their organisations.

**Audit and analytics events**: append-only `AuditEvent` rows for every state-changing action, plus `POST /v1/analytics/events` for product analytics.

**Booking state machine**: enforced in code (frozen — see §K and §L).

**PDI workflow**: technician onboarding → verification → assignment → accept/start → checklist → evidence → pass/fail → payout eligibility. See §J.

**Finance, payouts, reconciliation**: escrow ledger, dual-control payout/refund approval, amount bounds, and a reconciliation engine. See §K and `docs/operations/finance-hardening.md`.

**Pilot controls and scorecard**: a singleton `pilot_config` row (concurrent-booking cap, required verified supplier, forced-PDI threshold) and an exit-gate scorecard. See §K and `docs/operations/pilot-runbook.md`.

**Mining operating vertical** (additive expansion): a mining surface that **reuses** the existing customer/supplier/operator/PDI/lowbed/booking/payment/ops/admin/reporting foundations rather than replacing them. It adds mining projects, mine sites, site requirements, shift templates, mining bookings (seven configurable pricing bases), shift/production/downtime logging, change orders, compliance gating and six role dashboards, plus a mining order-builder and a homepage mining section on the web app. Construction workflows and routes are untouched. See `docs/operations/mining-vertical.md`.

***

## B. Prerequisites

| Prerequisite                                  | Local                                                                | Staging / pilot production                          | Verified by                             |
| --------------------------------------------- | -------------------------------------------------------------------- | --------------------------------------------------- | --------------------------------------- |
| Node.js ≥ 22                                  | required — **repository-verified** (`engines.node`)                  | required                                            | `node --version`                        |
| pnpm 12.21.0                                  | required — **repository-verified** (`packageManager`)                | required (CI uses `pnpm/action-setup@v4`)           | `pnpm --version`                        |
| PostgreSQL                                    | **not required** — an embedded Postgres is booted by `pnpm db:start` | managed Postgres instance — **EXTERNAL ACTION**     | `pnpm db:migrate:status`                |
| Docker                                        | **not required** for local dev or tests                              | required on the deploy host for the compose rollout | `docker --version`                      |
| Git                                           | required                                                             | required                                            | `git --version`                         |
| Repository access                             | required                                                             | required (CI checkout)                              | —                                       |
| AWS or S3-compatible account + private bucket | not required (local driver)                                          | required — **EXTERNAL ACTION**                      | `pnpm storage:check`                    |
| Paystack account (test then live)             | not required (`mock`)                                                | required — **EXTERNAL ACTION**                      | `/health/ready` payments component      |
| Twilio account (SMS + WhatsApp)               | not required (`console`)                                             | required — **EXTERNAL ACTION**                      | `/health/ready` notifications component |
| Google/Mapbox account                         | not required (`manual`)                                              | optional — **EXTERNAL ACTION**                      | `GEO_PROVIDER`                          |
| Production domain + HTTPS                     | not required                                                         | required — **EXTERNAL ACTION**                      | `API_PUBLIC_URL` must be `https://`     |
| Browser/mobile testing                        | a modern browser or Chrome device emulation                          | same                                                | manual                                  |

No Docker is required for CI or the local test suite: `embedded-postgres` boots a disposable cluster.

***

## C. Exact command reference

All commands are run from the repository root unless the "Where" column says otherwise. "Mutates" indicates the command changes files or data.

### Dependency installation

| Command        | Where | Purpose                            | Mutates       | Needs DB | Needs API/worker | Safe env | Expected output | Common failure / remedy                        |
| -------------- | ----- | ---------------------------------- | ------------- | -------- | ---------------- | -------- | --------------- | ---------------------------------------------- |
| `pnpm install` | root  | Install all workspace dependencies | node\_modules | no       | no               | all      | "Done"          | Lockfile drift → use `--frozen-lockfile` in CI |

### Prisma / client generation

| Command                | Where | Purpose                                    | Mutates          | Needs DB | Safe env | Expected                  | Failure / remedy                          |
| ---------------------- | ----- | ------------------------------------------ | ---------------- | -------- | -------- | ------------------------- | ----------------------------------------- |
| `pnpm generate`        | root  | Generate Prisma client (`prisma generate`) | generated client | no       | all      | "Generated Prisma Client" | Schema error → run `pnpm prisma:validate` |
| `pnpm prisma:validate` | root  | Validate the Prisma schema                 | no               | no       | all      | "The schema is valid"     | Fix the reported schema error             |

### Database validate / migration

| Command                  | Where | Purpose                             | Mutates          | Needs DB | Safe env                            | Expected                         | Failure / remedy                           |
| ------------------------ | ----- | ----------------------------------- | ---------------- | -------- | ----------------------------------- | -------------------------------- | ------------------------------------------ |
| `pnpm db:start`          | root  | Boot embedded Postgres (dev)        | `.pgdata`        | —        | local only                          | "ready to accept connections"    | Port 5433 busy → change `EMBEDDED_PG_PORT` |
| `pnpm db:stop`           | root  | Stop embedded Postgres              | no               | —        | local only                          | stopped                          | —                                          |
| `pnpm db:migrate`        | root  | Create+apply a migration (dev)      | schema + DB      | yes      | **local only — never staging/prod** | "migration applied"              | Use `migrate:deploy` for deployed envs     |
| `pnpm db:migrate:deploy` | root  | Apply pending migrations            | DB               | yes      | staging / prod                      | "All migrations applied"         | —                                          |
| `pnpm db:migrate:status` | root  | Show pending/applied migrations     | no               | yes      | all                                 | "Database schema is up to date!" | Connection error → check `DATABASE_URL`    |
| `pnpm db:seed`           | root  | Load deterministic Abuja pilot data | DB               | yes      | local / staging                     | seed summary                     | Re-running is idempotent (upsert-based)    |
| `pnpm db:reset`          | root  | Drop, recreate, migrate, seed       | DB (destructive) | yes      | **local only**                      | reset summary                    | Never run against staging/production       |

### Servers

| Command           | Where | Purpose                           | Needs DB | Expected           | Failure / remedy                                             |
| ----------------- | ----- | --------------------------------- | -------- | ------------------ | ------------------------------------------------------------ |
| `pnpm dev:api`    | root  | API dev server (watch) on `:4000` | yes      | "Server listening" | Boot refusal → read the fatal list it prints                 |
| `pnpm dev:worker` | root  | Dedicated worker (watch)          | yes      | worker polling     | Set `JOBS_WORKER_ENABLED=false` on the API when running this |
| `pnpm dev:web`    | root  | Next.js dev server on `:3000`     | no       | "Ready in …"       | Needs `NEXT_PUBLIC_API_URL` pointing at the API              |

### Type-checking and tests

| Command                                | Where | Purpose                       | Needs DB          | Expected                      |
| -------------------------------------- | ----- | ----------------------------- | ----------------- | ----------------------------- |
| `pnpm typecheck`                       | root  | Type-check all workspaces     | no                | no errors                     |
| `pnpm typecheck:test`                  | root  | Type-check API tests          | no                | no errors                     |
| `pnpm test`                            | root  | All workspace tests           | yes (auto)        | pass                          |
| `pnpm --filter @abuja/api test:unit`   | root  | Unit tests                    | no                | `pass N`, `fail 0`            |
| `pnpm --filter @abuja/api test:e2e`    | root  | End-to-end tests (serialised) | yes (auto booted) | `pass N`, `fail 0`            |
| `pnpm --filter @abuja/api test:bundle` | root  | Build-bundle boot guard       | no                | app constructs, no port bound |

### Build / verify / smoke

| Command                  | Where | Purpose                                                                                                      | Needs API                   | Safe env       | Expected            |
| ------------------------ | ----- | ------------------------------------------------------------------------------------------------------------ | --------------------------- | -------------- | ------------------- |
| `pnpm build`             | root  | Build API (tsup) and web (Next.js)                                                                           | no                          | all            | dist/ + .next/      |
| `pnpm verify`            | root  | **Canonical gate**: generate → prisma:validate → typecheck → typecheck:test → api test → build → test:bundle | no                          | all            | exit code 0         |
| `pnpm smoke`             | root  | Post-deploy read-only probes                                                                                 | **yes** (running API)       | staging / prod | `5/5 probes passed` |
| `pnpm storage:check`     | root  | Object-storage readiness probe                                                                               | no (needs configured store) | all            | PASS rows (see §F)  |
| `pnpm loadtest`          | root  | Load/regression harness                                                                                      | yes                         | all            | p95 report          |
| `pnpm perf:check`        | root  | Enforce absolute p95 targets                                                                                 | yes                         | all            | exit 0 on target    |
| `pnpm loadtest:baseline` | root  | Record a new perf baseline                                                                                   | yes                         | all            | writes baseline     |

> **Lint/formatting:** there is **no** lint or formatter script in the repository (deferred; see `docs/operations/ci-cd.md`). Do not assume one exists.

> **Provider health checks:** there is no separate "provider health" command. Provider readiness is exposed through the single probe `GET /health/ready` (see §G) and, for storage, through `pnpm storage:check`.

***

## D. First-time local setup

Run from the repository root.

**Seeded local participants** (for manual testing): super-admin `+2348000000001`, finance `+2348000012` (as seeded), customer `+2348000000002`, machine owner `+2348000000003`; operator `operator_demo_cat320`; technician `technician_demo_01`; lowbed plate `ABJ-123-XA`. OTP is echoed in the API response locally (`OTP_DEV_ECHO=true`).

> **Warning:** local mock payments, console notifications, local storage, OTP echo, and synthetic documents must never be used for real customers or real KYC.

***

## E. Complete environment-variable reference

Source of truth: `apps/api/src/env.ts` (zod schema, fail-fast at boot) and `.env.example`. "Secret?" = must live in a server-side secret store. Values are never printed by tooling.

| Variable                           | Env    | Secret? | Allowed values / default                                       | Purpose                                                                             | Where configured      | Failure mode                                             |
| ---------------------------------- | ------ | ------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------- | --------------------- | -------------------------------------------------------- |
| `NODE_ENV`                         | all    | no      | `development` \| `test` \| `production`; default `development` | Node runtime mode                                                                   | `.env` / orchestrator | —                                                        |
| `APP_ENV`                          | all    | no      | `local` \| `staging` \| `production`; default `local`          | Deployment profile                                                                  | `.env` / orchestrator | —                                                        |
| `APP_MODE`                         | all    | no      | `standard` \| `presentation`; default `standard`               | Temporary demo mode (synthetic data, external providers off) — see `docs/operations/presentation-mode.md` | `.env` / orchestrator | **Fatal in production if** **`presentation`**            |
| `SERVICE_NAME`                     | all    | no      | default `abuja-machinery-api`                                  | Build/telemetry identity                                                            | `.env`                | —                                                        |
| `APP_VERSION`                      | deploy | no      | default `0.1.0`                                                | Surfaced on `/health`                                                               | CI/CD                 | —                                                        |
| `APP_COMMIT`                       | deploy | no      | default `unknown`                                              | Commit identity                                                                     | CI/CD                 | —                                                        |
| `APP_BUILD_TIME`                   | deploy | no      | optional                                                       | Build timestamp                                                                     | CI/CD                 | —                                                        |
| `API_HOST`                         | all    | no      | default `0.0.0.0`                                              | API bind address                                                                    | `.env`                | —                                                        |
| `API_PORT`                         | all    | no      | default `4000`                                                 | API port                                                                            | `.env`                | —                                                        |
| `API_PUBLIC_URL`                   | all    | no      | url; default `http://localhost:4000`                           | Public base URL; used for signed local URLs, confirm links, notification deep links | `.env`                | **Fatal in production if not https**                     |
| `WEB_PUBLIC_URL`                   | all    | no      | url; default `http://localhost:3000`                           | Deep links into the web app (PDI, confirm)                                          | `.env`                | Broken notification links                                |
| `CORS_ORIGINS`                     | all    | no      | comma list; default `http://localhost:3000`                    | Allowed browser origins                                                             | `.env`                | **Fatal in production if localhost**                     |
| `TRUST_PROXY`                      | all    | no      | `true` \| `false` \| CIDR/IP list; default `true`              | Rate-limit / client-IP trust                                                        | `.env`                | Warning in production if `true` (pin to LB)              |
| `DATABASE_URL`                     | all    | **yes** | required                                                       | Postgres connection                                                                 | secret store          | Fatal if missing                                         |
| `OBJECT_STORAGE_DRIVER`            | all    | no      | `local` \| `s3`; default `local`                               | Upload backend                                                                      | `.env`                | **Fatal in production if** **`local`**                   |
| `UPLOADS_DIR`                      | local  | no      | default `./uploads`                                            | Local-driver directory                                                              | `.env`                | —                                                        |
| `MAX_UPLOAD_BYTES`                 | all    | no      | default `8388608` (8 MB)                                       | Hard upload ceiling                                                                 | `.env`                | Oversize upload rejected                                 |
| `STORAGE_SIGNED_URL_TTL_SECONDS`   | all    | no      | default `900`                                                  | Signed-URL lifetime                                                                 | `.env`                | Too long = privacy risk                                  |
| `STORAGE_ALLOWED_MIME`             | all    | no      | optional comma list                                            | Override MIME allow-list                                                            | `.env`                | —                                                        |
| `STORAGE_SCANNER`                  | all    | no      | `signature` \| `none`; default `signature`                     | Malware/file-type scan                                                              | `.env`                | Warning when deployed and `none`                         |
| `S3_BUCKET`                        | s3     | no      | required when driver=s3                                        | Bucket name                                                                         | `.env`/secret store   | **Fatal when driver=s3 and unset (deployed)**            |
| `S3_REGION`                        | s3     | no      | default `auto`                                                 | AWS region or `auto` (R2)                                                           | `.env`                | Wrong region → `PermanentRedirect`                       |
| `S3_ENDPOINT`                      | s3     | no      | optional url                                                   | Custom endpoint (R2/MinIO); omit for AWS                                            | `.env`                | —                                                        |
| `S3_ACCESS_KEY_ID`                 | s3     | **yes** | optional (instance role)                                       | Static access key                                                                   | secret store          | Warning if unset (ambient creds)                         |
| `S3_SECRET_ACCESS_KEY`             | s3     | **yes** | optional (instance role)                                       | Static secret                                                                       | secret store          | Warning if unset                                         |
| `S3_FORCE_PATH_STYLE`              | s3     | no      | `true` \| `false`; default `true`                              | Path-style (R2/MinIO) vs virtual-host (AWS)                                         | `.env`                | Wrong value → 400/redirect                               |
| `JWT_SECRET`                       | all    | **yes** | ≥16 chars; required                                            | Access-token signing                                                                | secret store          | **Fatal in production if placeholder**                   |
| `JWT_EXPIRES_IN`                   | all    | no      | default `12h`                                                  | Access-token lifetime                                                               | `.env`                | —                                                        |
| `OTP_TTL_SECONDS`                  | all    | no      | default `300`                                                  | OTP validity                                                                        | `.env`                | —                                                        |
| `OTP_LENGTH`                       | all    | no      | 4–8; default `6`                                               | OTP digits                                                                          | `.env`                | —                                                        |
| `OTP_DEV_ECHO`                     | local  | no      | `true` \| `false`; default `false`                             | Echo OTP in API response (dev only)                                                 | `.env`                | **Fatal in production if** **`true`**                    |
| `NOTIFICATIONS_PROVIDER`           | all    | no      | `twilio` \| `console`; default `console`                       | Message delivery                                                                    | `.env`                | **Fatal in production if** **`console`**                 |
| `TWILIO_ACCOUNT_SID`               | deploy | **yes** | required when twilio                                           | Twilio account                                                                      | secret store          | **Fatal (deployed) if missing when twilio**              |
| `TWILIO_AUTH_TOKEN`                | deploy | **yes** | required when twilio                                           | Twilio auth                                                                         | secret store          | Fatal (deployed) if missing                              |
| `TWILIO_WHATSAPP_FROM`             | deploy | no      | e.g. `whatsapp:+14155238886`                                   | WhatsApp sender                                                                     | secret store          | WhatsApp sends fail                                      |
| `TWILIO_SMS_FROM`                  | deploy | no      | E.164 or Messaging Service SID                                 | SMS sender                                                                          | secret store          | SMS sends fail                                           |
| `CHECKIN_LATE_SYNC_HOURS`          | all    | no      | default `24`                                                   | Late-sync flag window                                                               | `.env`                | —                                                        |
| `SMS_WEBHOOK_SECRET`               | deploy | **yes** | optional                                                       | Signs inbound `POST /webhooks/sms`                                                  | secret store          | Unset ⇒ webhook refuses all traffic (412) + boot warning |
| `PAYMENTS_PROVIDER`                | all    | no      | `paystack` \| `mock`; default `mock`                           | Payment provider                                                                    | `.env`                | **Fatal in production if** **`mock`**                    |
| `PAYSTACK_SECRET_KEY`              | deploy | **yes** | required when paystack                                         | API + webhook verification                                                          | secret store          | **Fatal (deployed) if missing**                          |
| `PAYSTACK_PUBLIC_KEY`              | deploy | no      | optional                                                       | Client checkout (not read by API)                                                   | secret store          | —                                                        |
| `PAYSTACK_WEBHOOK_SECRET`          | deploy | **yes** | optional (defaults to secret key)                              | Webhook signing                                                                     | secret store          | —                                                        |
| `WEBHOOK_MAX_BYTES`                | all    | no      | default `65536`                                                | Webhook body DoS cap                                                                | `.env`                | Oversize → 413                                           |
| `FINANCE_APPROVAL_THRESHOLD_MINOR` | all    | no      | default `50000000` (₦500,000)                                  | Dual-control threshold                                                              | `.env`                | —                                                        |
| `PAYMENT_AMOUNT_TOLERANCE_MINOR`   | all    | no      | default `0`                                                    | Overpayment tolerance                                                               | `.env`                | —                                                        |
| `ANALYTICS_ENABLED`                | all    | no      | `true` \| `false`; default `true`                              | Analytics capture                                                                   | `.env`                | —                                                        |
| `LOG_LEVEL`                        | all    | no      | `fatal`…`trace`; default `info`                                | Log verbosity                                                                       | `.env`                | —                                                        |
| `METRICS_ENABLED`                  | all    | no      | `true` \| `false`; default `true`                              | Expose `GET /metrics`                                                               | `.env`                | —                                                        |
| `METRICS_TOKEN`                    | deploy | **yes** | optional                                                       | Bearer gate for `/metrics`                                                          | secret store          | Warning (deployed) if unset                              |
| `ALERT_WEBHOOK_URL`                | deploy | no      | optional url                                                   | Critical-alert sink                                                                 | secret store          | No alerts delivered                                      |
| `ALERT_WEBHOOK_SECRET`             | deploy | **yes** | optional                                                       | Signs alert deliveries (`x-alert-signature`)                                        | secret store          | Warning if unset                                         |
| `ERROR_TRACKING_WEBHOOK_URL`       | deploy | no      | optional url                                                   | 5xx error sink                                                                      | secret store          | Warning (deployed) if unset                              |
| `ERROR_TRACKING_SECRET`            | deploy | **yes** | optional                                                       | Signs error deliveries (`x-error-signature`)                                        | secret store          | Warning if unset                                         |
| `ERROR_TRACKING_MAX_PER_MIN`       | all    | no      | default `60`                                                   | Error-report rate cap                                                               | `.env`                | —                                                        |
| `GEO_PROVIDER`                     | all    | no      | `manual` \| `google` \| `mapbox`; default `manual`             | Geospatial driver                                                                   | `.env`                | —                                                        |
| `GOOGLE_MAPS_API_KEY`              | deploy | **yes** | required when google                                           | Google geocoding/routing                                                            | secret store          | **Fatal (deployed) if missing when google**              |
| `MAPBOX_ACCESS_TOKEN`              | deploy | **yes** | required when mapbox                                           | Mapbox geocoding/routing                                                            | secret store          | **Fatal (deployed) if missing when mapbox**              |
| `GEO_ROAD_FACTOR`                  | all    | no      | default `1.3`                                                  | Straight-line → road-distance scale                                                 | `.env`                | —                                                        |
| `DOCUMENT_EXPIRY_WARN_DAYS_30`     | all    | no      | default `30`                                                   | Outer expiry window                                                                 | `.env`                | —                                                        |
| `DOCUMENT_EXPIRY_WARN_DAYS_14`     | all    | no      | default `14`                                                   | Middle window                                                                       | `.env`                | —                                                        |
| `DOCUMENT_EXPIRY_WARN_DAYS_7`      | all    | no      | default `7`                                                    | Inner window                                                                        | `.env`                | —                                                        |
| `JOBS_WORKER_ENABLED`              | all    | no      | `true` \| `false`; default `true`                              | In-process worker                                                                   | `.env`                | —                                                        |
| `JOBS_POLL_INTERVAL_MS`            | all    | no      | default `2000`                                                 | Worker poll cadence                                                                 | `.env`                | —                                                        |
| `JOBS_CONCURRENCY`                 | all    | no      | 1–50; default `5`                                              | Jobs claimed per tick                                                               | `.env`                | —                                                        |

**Dev-only convenience variables** (present in `.env.example`, consumed by scripts, **not** in the API zod schema): `EMBEDDED_PG_PORT` (default `5433`), `EMBEDDED_PG_DATA_DIR` (default `./.pgdata`), `WEB_PORT` (default `3000`).

**Per-profile templates:** local → `.env.example`; staging → `.env.staging.example`; production → `.env.production.example`. Full secret inventory: `docs/operations/secrets-and-configuration.md`.

**Pre-deploy secret check (no values printed):**

```bash
APP_ENV=production NODE_ENV=production node --import tsx apps/api/src/env.ts && echo "env OK"
```

***

## F. AWS S3 and object-storage guide

The application stores every uploaded binary (machine photos, KYC documents, PDI evidence) in an object store, never in Postgres. The backend is a deployment decision (`OBJECT_STORAGE_DRIVER`), not a code change. Every `Asset` row records the provider that holds it, so mixed states are safe.

### F.1 Configure AWS S3 (EXTERNAL ACTION — operator)

### F.2 Least-privilege IAM guidance

The `s3` driver uses `@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner`. Grant only the operations the code performs, scoped to the one bucket:

**Do not grant account-wide administrator access.** Keep the bucket private; because the application uses presigned URLs, objects must not be public.

### F.3 `pnpm storage:check` — the readiness probe

`apps/api/scripts/storage-readiness-check.ts` (wired as root `pnpm storage:check`). It loads `.env`/`.env.local`, exercises the **real** object-store facade, and prints a row per check without ever printing secret values. It distinguishes, in order:

Exit code 0 = ready (or ready with warnings); 1 = a blocking FAIL. It **never** uploads real KYC data. Against the local driver it reports `PASS WITH WARNINGS` (the local driver is fine for development, never for real KYC).

### F.4 Verified status

Only the **`local`** driver has been exercised end-to-end in this repository (by the unit and e2e suites and by `pnpm storage:check`). A **live AWS S3 or other S3-compatible bucket has NOT been verified** by TRAE — that requires a real bucket and credentials (**EXTERNAL ACTION**). The `s3` code path is implemented and the contract is covered by unit tests, but live-bucket confirmation must be performed in the intended deployment environment before collecting real KYC.

***

## G. Provider configuration guides

Each provider has an adapter, environment variables, a sandbox/production distinction, a health check and a manual fallback. Detail: `docs/operations/provider-integration-guide.md`.

| Provider                  | Purpose                      | Adapter                                    | Selector / default                          | Live credentials                                                                       | Health check                                    | Webhook route / signing                                                                        | Rollback / disable                                    | Live status                                                                           |
| ------------------------- | ---------------------------- | ------------------------------------------ | ------------------------------------------- | -------------------------------------------------------------------------------------- | ----------------------------------------------- | ---------------------------------------------------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------- |
| **Paystack**              | Customer payment collection  | `apps/api/src/integrations/payments/`      | `PAYMENTS_PROVIDER`; default `mock`         | `PAYSTACK_SECRET_KEY` (+`PAYSTACK_WEBHOOK_SECRET`)                                     | `/health/ready` `payments`                      | `POST /webhooks/paystack`, `x-paystack-signature` (HMAC-SHA512)                                | set `PAYMENTS_PROVIDER=mock` (dev only) or rotate key | Sandbox contract-tested; live test charge **not** run                                 |
| **Twilio**                | SMS + WhatsApp notifications | `apps/api/src/integrations/notifications/` | `NOTIFICATIONS_PROVIDER`; default `console` | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` (+`TWILIO_SMS_FROM`, `TWILIO_WHATSAPP_FROM`) | `/health/ready` `notifications`                 | `POST /webhooks/sms` (inbound), `x-sms-signature` (HMAC-SHA256), gated by `SMS_WEBHOOK_SECRET` | provider idempotent; disable by `console` (dev)       | Sandbox contract-tested; live send **not** run                                        |
| **S3-compatible storage** | Private upload storage       | `apps/api/src/lib/objectstore/`            | `OBJECT_STORAGE_DRIVER`; default `local`    | `S3_BUCKET` (+ keys or instance role)                                                  | `/health/ready` `storage`, `pnpm storage:check` | n/a                                                                                            | set `local` (dev only)                                | Local verified; live bucket **not** verified                                          |
| **Google / Mapbox**       | Geocoding + routing          | `apps/api/src/lib/geo/provider.ts`         | `GEO_PROVIDER`; default `manual` (offline)  | `GOOGLE_MAPS_API_KEY` / `MAPBOX_ACCESS_TOKEN`                                          | not on readiness path (degrades to manual)      | n/a                                                                                            | switch to `manual`                                    | Sandbox contract-tested; live key **not** run; `manual` is the approved pilot default |
| **Error tracking**        | Ship 5xx events              | error handler                              | `ERROR_TRACKING_WEBHOOK_URL`                | `ERROR_TRACKING_SECRET` (signing)                                                      | n/a                                             | outbound POST, `x-error-signature`                                                             | clear the URL                                         | Not configured in repo                                                                |
| **Alerting**              | Critical-signal delivery     | `alerts.evaluate` job                      | `ALERT_WEBHOOK_URL`                         | `ALERT_WEBHOOK_SECRET` (signing)                                                       | `/v1/admin/observability`                       | outbound POST, `x-alert-signature`                                                             | clear the URL                                         | Not configured in repo                                                                |
| **Metrics protection**    | Gate `GET /metrics`          | observability plugin                       | `METRICS_ENABLED`, `METRICS_TOKEN`          | `METRICS_TOKEN`                                                                        | `GET /metrics`                                  | scrape with `Authorization: Bearer`                                                            | `METRICS_ENABLED=false`                               | —                                                                                     |

**Message templates present** (`NotificationTemplate`): `otp.login` (SMS), `supplier.confirm` (WhatsApp), `booking.confirmed` (WhatsApp), `pdi.scheduled` (WhatsApp), `check_in.sms_reply` (SMS). **Gaps to close before pilot** (per `docs/operations/provider-integration-guide.md`): payment-update, payout, dispatch-update, breakdown-escalation and failed-delivery messages.

***

## H. Onboarding operations guide

Four self-service participant roles plus customer, operations reviewer and finance reviewer. All self-service endpoints require the `onboarding:self` permission and are additionally guarded by **ownership** checks server-side.

Where a KYC document or credential needs the file itself, the web form uploads it first to `POST /v1/assets` with `kind:"DOCUMENT"` (multipart base64, size/MIME/magic-byte/scanner gated) and then links the returned `assetId` when recording the document or credential. The binary lands in private object storage; only the uploader and platform staff can read it back, through an expiring signed URL.

### H.1 Machine owner (self-service, web `/partners` → "Machinery Owner" tab)

| Step                               | API                                                                                   | Web                       |
| ---------------------------------- | ------------------------------------------------------------------------------------- | ------------------------- |
| Sign up as supplier intent         | `POST /auth/verify-otp` with `intent:"SUPPLIER"`                                      | `/signup`                 |
| Create supplier profile            | `POST /v1/onboarding/supplier`                                                        | `/partners`               |
| Add KYC/compliance document        | `POST /v1/onboarding/suppliers/:id/documents`                                         | `/partners`               |
| Delete a draft/rejected document   | `DELETE /v1/onboarding/suppliers/:id/documents/:documentId`                           | `/partners`               |
| Add a machine (with rate + photos) | `POST /v1/onboarding/machines`, `POST /v1/onboarding/machines/:id/photos`             | `/partners`               |
| Submit for review                  | `POST /v1/onboarding/suppliers/:id/submit`, `POST /v1/onboarding/machines/:id/submit` | `/partners`               |
| See status / resume                | `GET /v1/onboarding/me`                                                               | `/partners`, `/dashboard` |

Required supplier document code: `CAC_CERTIFICATE` (required); `TIN`, `PUBLIC_LIABILITY_INSURANCE` (per seed). Machine documents: `PROOF_OF_OWNERSHIP`, `MACHINE_INSURANCE`. Submission is blocked (`409`) until required KYC is complete and each machine has ≥1 photo and a positive daily rate.

### H.2 Operator (self-service, web `/partners` → "Operator & KYC" tab)

| Step                                              | API                                                             |
| ------------------------------------------------- | --------------------------------------------------------------- |
| Create profile                                    | `POST /v1/onboarding/operators`                                 |
| Edit profile                                      | `PATCH /v1/onboarding/operators/:id`                            |
| Add credential (KYC)                              | `POST /v1/onboarding/operators/:id/credentials`                 |
| Delete credential                                 | `DELETE /v1/onboarding/operators/:id/credentials/:credentialId` |
| Add work experience                               | `POST /v1/onboarding/operators/:id/experience`                  |
| Submit for review                                 | `POST /v1/onboarding/operators/:id/submit`                      |
| Publish / unpublish to directory (after VERIFIED) | `POST /v1/onboarding/operators/:id/publish` / `unpublish`       |
| List own profiles + KYC status                    | `GET /v1/onboarding/operators`, `GET /v1/onboarding/me`         |

Operator credential types: `HEAVY_EQUIPMENT_LICENCE` (required), `GOVERNMENT_ID` (required), `MEDICAL_FITNESS` (optional). Submission requires KYC complete **and** a daily rate set. Publication requires `status = VERIFIED` (HUMAN DECISION by a compliance reviewer).

### H.3 Lowbed provider (self-service, web `/partners` → "Flatbed Trucks" tab)

| Step                            | API                                                                  |
| ------------------------------- | -------------------------------------------------------------------- |
| Add flatbed compliance document | `POST /v1/onboarding/suppliers/:id/documents` (scope `LOWBED` codes) |
| Register a lowbed               | `POST /v1/onboarding/lowbeds`                                        |
| List own lowbeds                | `GET /v1/onboarding/lowbeds`                                         |

A lowbed is created `PENDING_VERIFICATION` with a base mobilisation rate and is selectable only after review. Required documents (scope `LOWBED`): `VEHICLE_REGISTRATION`, `HAULAGE_INSURANCE` — recorded against the provider's supplier profile (a lowbed provider signs up with the `SUPPLIER` intent) and uploaded through the lowbed tab's "Flatbed compliance documents" card. Plate numbers must be unique.

### H.4 PDI technician (self-service, web `/technician`)

| Step                         | API                                                               |
| ---------------------------- | ----------------------------------------------------------------- |
| Create profile               | `POST /v1/onboarding/technicians`                                 |
| Edit profile / service areas | `PATCH /v1/onboarding/technicians/:id`                            |
| Add credential               | `POST /v1/onboarding/technicians/:id/credentials`                 |
| Delete credential            | `DELETE /v1/onboarding/technicians/:id/credentials/:credentialId` |
| Submit for review            | `POST /v1/onboarding/technicians/:id/submit`                      |
| List own profiles            | `GET /v1/onboarding/technicians`, `GET /v1/onboarding/me`         |

Technician credential type (scope `TECHNICIAN`): `TECHNICIAN_CERTIFICATION` (required). A technician becomes selectable only when an operations reviewer sets `status = VERIFIED` (HUMAN DECISION) — being created never auto-publishes them.

### H.5 Customers, operations reviewers, finance reviewers

### H.6 Status vocabulary

***

## I. Customer order and operator-directory guide

```
Customer signup
 → machine selection
 → operator selection (or customer-provided operator)
 → PDI selection or forced-PDI
 → lowbed/delivery selection
 → final price
 → quote
 → confirmation
 → payment
 → booking timeline
```

**Web pages:** `/book` (5-step configurator: machine → operator → inspection → delivery → review), `/directory` (verified operators and lowbeds), `/operators/[id]` (public operator profile), `/confirm/[token]` (tokenised booking confirmation), `/checkin` (offline-first operator check-in).

**API:** `POST /v1/quotes`, `PATCH /v1/quotes/:id`, `GET /v1/quotes/:id/availability`, `POST /v1/quotes/:id/hold`, `POST /v1/quotes/:id/release`, `GET /v1/quotes/mine/active`; `POST /v1/bookings`; `GET /v1/bookings`, `GET /v1/bookings/:id`; `POST /v1/bookings/:id/cancel`; `POST /v1/bookings/:id/payment-intent`. Directory: `GET /v1/directory/operators`, `GET /v1/directory/operators/:id`, `GET /v1/directory/lowbeds`.

**Eligibility & display rules (enforced server-side):**

Acceptance evidence for this journey is produced by the E2E suites `order-builder.test.ts` and `operator-profiles.test.ts` (see the readiness report §5).

***

## J. PDI guide

**Technician workflow (web** **`/pdi`,** **`/pdi/[id]`):**

**Assignment** (operations): `POST /v1/bookings/:id/pdi` (`pdi:assign`). **Waive**: `POST /v1/bookings/:id/pdi/waive` (`pdi:assign`) with a mandatory reason (audited `pdi.waived`).

**Pass/fail and gating:** a failed PDI puts the booking in `PDI_FAILED` — it cannot reach dispatch and cannot be force-overridden. Resolution: swap the machine, cancel, refund, or a formal waiver. A pass (or waiver) is required by the payout release guard before a payout can be released.

**Selection eligibility (server-enforced):** a technician is selectable only when `VERIFIED`, with no expired credential, and not committed to an overlapping booking. Error code `TECHNICIAN_NOT_ELIGIBLE` with issues `TECHNICIAN_NOT_FOUND`, `TECHNICIAN_NOT_VERIFIED`, `TECHNICIAN_CREDENTIAL_EXPIRED`, `TECHNICIAN_UNAVAILABLE`.

**Supervised fallback:** an operator may submit on the technician's behalf, or an operator/ops user may waive with a reason.

**Payout eligibility:** a technician becomes eligible for payout only after the approved completion state (PDI passed/waived and the booking dispatch-ready or complete), subject to the same dual-control and reconciliation guards as other payouts (§K).

**Troubleshooting broken links:** if a notification link does not open, verify `WEB_PUBLIC_URL` (link base) and `API_PUBLIC_URL` (API base) are set correctly and reachable; then check the assignment exists via `GET /v1/pdi/assigned`.

***

## K. Operations and finance guide

**Operations work surfaces** (all gated on `isPlatformStaff` plus the listed permission; all return explicit 403s for non-staff):

| Page                   | URL                  | Permission(s)                         | Shows                                               | Safe actions                                    | Audit effect                  |
| ---------------------- | -------------------- | ------------------------------------- | --------------------------------------------------- | ----------------------------------------------- | ----------------------------- |
| Command centre         | `/ops`               | `report:read` etc.                    | Exception queue (critical→warning→info), bookings   | open booking, act on exceptions                 | read-only                     |
| Finance workstation    | `/ops/finance`       | `payment:read`, `payout:*`            | escrow, pending payouts/refunds, reconciliation     | release/approve payout, process/approve refund  | `payout.*`, `refund.*` events |
| Compliance workstation | `/ops/compliance`    | `supplier:verify`                     | supplier + document queues                          | verify/reject supplier, approve/reject document | `supplier.*`, document events |
| Technician review      | `/ops/technicians`   | `technician:manage`/`supplier:verify` | technician queue                                    | verify/reject/suspend technician                | `technician.*`                |
| Config                 | `/ops/config`        | `config:read`                         | territories, areas, corridors, zones, hours, policy | read-only                                       | —                             |
| Jobs                   | `/ops/jobs`          | `job:read`/`job:manage`               | queue health                                        | retry/cancel/run queue                          | —                             |
| Observability          | `/ops/observability` | `observability:read`                  | health signals + queue depth (30 s refresh)         | read-only                                       | —                             |
| Feature flags          | `/ops/flags`         | `flag:read`/`flag:manage`             | flags + overrides                                   | toggle, rollout %, kill switch                  | `flag.*` events               |
| Pilot console          | `/ops/pilot`         | `pilot:read`/`pilot:manage`           | controls, scorecard, debriefs, interventions        | adjust controls, log intervention/debrief       | `pilot.*` events              |

**Exception kinds** (command centre): `dispute_open`, `incident_open`, `milestone_overdue`, `job_dead_letter` (critical); `confirmation_pending`, `pdi_pending`, `payout_pending`, `refund_pending`, `supplier_pending`, `document_pending`, `document_expiring` (warning).

**Finance model:** customer payment → escrow ledger → supply-side payouts (supplier + operator + lowbed + technician) plus platform fee. **Dual control:** a payout release or refund at/above `FINANCE_APPROVAL_THRESHOLD_MINOR` must be approved by a *different* user (`payout:approve` / `refund:approve`); self-approval → `403`. **Amount bounds:** underpayment always rejected; overpayment beyond `PAYMENT_AMOUNT_TOLERANCE_MINOR` rejected. **Release guards** block a payout when the booking is closed/not dispatch-ready, the PDI is pending/failed, or an open incident, dispute or reconciliation finding exists. **Reconciliation engine** runs every 15 minutes (`reconcile.ledger`). Full detail: `docs/operations/finance-hardening.md`.

**PDI payout conditions** and **incident/dispute holds** are part of the release guards above. **Failed/cancelled booking treatment** is handled by the booking state machine and refund paths.

> **Gross platform take is not profit, and the marketplace-versus-merchant-of-record treatment remains subject to the approved legal/finance decision** (see `docs/operations/unit-economics.md` and `docs/operations/pilot-decision-register.md` DR-03). This guidebook does not change those definitions.

***

## L. Source-of-truth and communication guide

WhatsApp, SMS, phone calls and email may be used operationally to coordinate with customers and suppliers, **but the platform is authoritative** for: quotes, booking changes, confirmations, PDI results, dispatch times, check-ins, breakdowns, extensions, cancellations, refunds, disputes and completion.

***

## M. Deployment, release, rollback and recovery guide

CI/CD is defined in `.github/workflows/ci.yml` (workflow **CI**) and `.github/workflows/cd.yml` (workflow **CD**). Detail: `docs/operations/ci-cd.md`, `docs/operations/deployment-runbook.md`.

**CI** (on every push to `main` and every PR):

**CD** (triggered by a successful CI run on `main`, or `workflow_dispatch`):

**Local equivalents:** `pnpm verify` reproduces CI; `pnpm smoke` reproduces the post-deploy probe set.

**Release procedure:** (1) take a pre-deploy snapshot; (2) deploy to staging, run `migrate:deploy`, run smoke; (3) run e2e against staging; (4) promote the same tag to production behind a flag where risky; (5) watch `/health/ready`, logs and alerts for 30 minutes; (6) roll back if unhealthy.

**Rollback:** application → redeploy the previous artefact; configuration → revert the secret/env change; database → restore the pre-deploy snapshot (migrations are forward-only — **never** `prisma migrate reset` against staging/production); feature-level → disable the flag (preferred).

**Graceful shutdown:** `apps/api/src/server.ts` drains in-flight requests on SIGINT/SIGTERM, disconnects Prisma, then exits. Allow ≥30 s termination grace.

**Placeholders / unconfigured infrastructure (must be set before a real deploy — EXTERNAL ACTION):** GitHub environments `staging` and `production` with required reviewers; secrets `STAGING_DATABASE_URL`, `STAGING_HOST`, `STAGING_USER`, `STAGING_SSH_KEY` and the `PRODUCTION_*` equivalents; variables `STAGING_BASE_URL`, `PRODUCTION_BASE_URL`, `NEXT_PUBLIC_API_URL`, `DEPLOY_DIR` (defaults to `/opt/abuja`). The compose host runs `api`, `worker` (same image, `node dist/worker.js`) and `web`; PostgreSQL is a managed instance, not containerised.

**Backup requirements:** see §O.

***

## N. Troubleshooting guide

| Symptom                                                             | Likely cause                                                                                  | Safe diagnostic                                           | Remediation                                                        | Restart/deploy needed | Owner                  |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------ | --------------------- | ---------------------- |
| Process exits at boot: "Environment configuration refused to start" | placeholder secret, mock provider, localhost CORS, non-https URL, local storage in production | read the printed fatal list (values redacted)             | fix the listed item                                                | redeploy              | Deployment admin       |
| `/health/ready` → `database: down`                                  | DB unreachable / bad `DATABASE_URL`                                                           | `/health/ready` components                                | fix connectivity/credentials                                       | redeploy              | Deployment admin       |
| `/health/ready` → `storage: down`                                   | local volume unwritable, or bucket unreachable / wrong `S3_BUCKET`                            | `pnpm storage:check`, `/health/ready`                     | fix mount/permissions or bucket/credentials                        | redeploy              | Deployment admin       |
| `503` on ready                                                      | a dependency down                                                                             | `/health/ready`                                           | do not shift traffic until green                                   | —                     | Deployment admin       |
| Prisma error / client out of date                                   | schema changed, client not regenerated                                                        | `pnpm generate`, `pnpm prisma:validate`                   | regenerate, redeploy                                               | redeploy              | Engineer               |
| Migration error                                                     | drift / manual DB change                                                                      | `pnpm db:migrate:status`                                  | apply migrations with `migrate:deploy`; restore snapshot if needed | redeploy              | Deployment admin       |
| CORS error in browser                                               | `CORS_ORIGINS` missing the web origin                                                         | browser console + `CORS_ORIGINS`                          | add the real origin                                                | redeploy              | Deployment admin       |
| OTP not received                                                    | `NOTIFICATIONS_PROVIDER=console` (dev), or Twilio misconfigured                               | `/health/ready` notifications; Twilio logs                | configure Twilio; check sender                                     | redeploy              | Ops / Deployment admin |
| Payment webhook ignored                                             | bad/absent signature, or config mismatch                                                      | `abuja_webhook_events_total` (result label) in `/metrics` | verify `PAYSTACK_WEBHOOK_SECRET`; resend                           | redeploy              | Finance / Engineer     |
| Duplicate webhook                                                   | provider retry                                                                                | `abuja_webhook_events_total{result="duplicate"}`          | none — idempotent by `event:reference`                             | —                     | —                      |
| Settlement not applied                                              | `payment.webhook_apply` job pending/failed                                                    | `/ops/jobs`                                               | retry the job                                                      | —                     | Ops                    |
| S3 upload rejected                                                  | oversize, wrong MIME, magic-byte mismatch, or infected                                        | `abuja_upload_attempts_total{result="rejected"}`          | fix the file/type/size                                             | —                     | User/Ops               |
| Signed URL fails                                                    | expired TTL / clock skew / bucket policy                                                      | `pnpm storage:check` `url-expiry` row                     | fix policy/clock; keep TTL short                                   | redeploy              | Deployment admin       |
| Signed URL works after expiry                                       | public bucket or wildcard policy                                                              | `pnpm storage:check` `private-access`/`url-expiry`        | revert bucket to private                                           | —                     | Deployment admin       |
| Scanner unavailable/disabled                                        | `STORAGE_SCANNER=none`                                                                        | boot warning                                              | set `signature`                                                    | redeploy              | Deployment admin       |
| PDI link broken                                                     | `WEB_PUBLIC_URL`/`API_PUBLIC_URL` wrong                                                       | open `{WEB_PUBLIC_URL}/pdi/<id>`                          | fix URLs; reassign                                                 | redeploy              | Ops                    |
| Permission denied (403) in console                                  | missing role/permission                                                                       | the page's 403 message                                    | assign the correct role                                            | —                     | Ops / Super admin      |
| Queue backlog / dead letters                                        | failed handler / dependency down                                                              | `/ops/jobs`, `abuja_queue_depth`                          | fix cause, retry jobs                                              | maybe                 | Ops / Engineer         |
| Error tracking silent                                               | `ERROR_TRACKING_WEBHOOK_URL` unset or sink down                                               | boot warning; sink logs                                   | set the URL/secret; check sink                                     | redeploy              | Ops                    |
| Smoke test fails                                                    | API down, component down, or security regression                                              | `pnpm smoke` output                                       | fix failing probe                                                  | maybe                 | Deployment admin       |
| Build fails                                                         | type error / missing generate                                                                 | `pnpm verify` locally                                     | fix and re-run                                                     | —                     | Engineer               |
| Local driver active in a deploy                                     | `OBJECT_STORAGE_DRIVER=local`                                                                 | `pnpm storage:check` `driver` row                         | set `s3`                                                           | redeploy              | Deployment admin       |

***

## O. Security, backup and data-handling

**Secrets:** never commit a real `.env`; only `.env.example` is tracked and `.env` is git-ignored. Real secrets live in a deployment secret store. Never place storage or provider credentials in frontend code, `NEXT_PUBLIC_*` variables, git, browser storage, `.env.example` with real values, or customer-visible API responses. Rotate per environment — dev, staging and production must never share `JWT_SECRET`, the Paystack key or Twilio credentials. Detail: `docs/operations/secrets-and-configuration.md`.

**Log redaction:** structured logs redact `authorization`, `cookie`, `x-api-key`, `set-cookie`, `password`, `otp`, `token`, `accessToken`, `refreshToken`, `secret` and `dataBase64`. Upload payloads are never logged.

**KYC isolation and signed URLs:** KYC documents are private — readable only by the uploader and platform staff, served through expiring signed URLs (`STORAGE_SIGNED_URL_TTL_SECONDS`). Media is served only after a clean/skipped scan. Cross-tenant access is rejected server-side (proved by `apps/api/test/e2e/kyc-privacy.test.ts`).

**Backups:** PostgreSQL is the system of record. Enable automated daily snapshots with PITR; retain ≥7 daily, 4 weekly, 12 monthly; take a manual pre-deploy snapshot before every `migrate:deploy`; store encrypted, off-region. Targets: RPO ≤15 min, RTO ≤1 hour. Quarterly restore drill:

```bash
SOURCE_DATABASE_URL=postgresql://…/prod \
SCRATCH_DATABASE_URL=postgresql://…/restore_drill \
./scripts/backup-restore-drill.sh
```

After any restore, reconcile provider settlements against the restored ledger before resuming payouts. Detail: `docs/operations/backup-and-restore.md`.

**Object-storage retention:** `Asset` rows carry `retentionUntil` and `deletedAt` (soft delete); the lifecycle **purge job is a tracked follow-up** (no automated purge runs today).

**Audit logs:** append-only; never mutate or delete rows. **Data correction:** append a reversing ledger entry for financial records; supersede operational evidence with a new record; move bookings only along legal state transitions.

**Incident escalation:** SEV-1–SEV-4 with auto-escalation to SEV-1 on negative escrow, unbacked paid payout, unresolved duplicate payment, a `down` readiness component, or a critical alert. Detail: `docs/operations/incident-response.md`.

**Never place in Git, logs, tickets or chat:** real KYC documents, identity numbers, bank details, provider credentials, or customer payment data.

***

## P. Glossary and ownership map

**Glossary:** *Escrow ledger* — internal record of customer funds held pending fulfilment. *GMV* — customer charge (context only, not platform income). *Platform take* — gross platform fee (not profit). *PDI* — pre-delivery inspection. *Mobilisation* — transporting a machine to site, usually by lowbed. *Lowbed* — flatbed truck. *Pilot controls* — DB-row caps that limit new bookings during the supervised pilot. *Hold* — a temporary reservation of a machine. *Signed URL* — a bearer token granting expiring object access. *APP\_ENV* — deployment profile. *Exception* — an item needing human attention on the command centre.

**Ownership map:**

| Area                                                      | Owner                                        |
| --------------------------------------------------------- | -------------------------------------------- |
| Code, tests, migrations, documentation, config validation | **Engineering (TRAE/code)**                  |
| Deployment, secrets entry, host/DB/domain/TLS             | **Deployment administrator (EXTERNAL)**      |
| AWS/S3 bucket, Paystack, Twilio, Google/Mapbox accounts   | **Provider/owner (EXTERNAL)**                |
| Supplier/technician verification decisions, KYC review    | **Operations / Compliance (HUMAN DECISION)** |
| Payout/refund approval above threshold                    | **Finance (HUMAN DECISION)**                 |
| Legal wording, merchant-of-record, contracting            | **Legal + Finance (EXTERNAL)**               |
| Participant recruitment, field verification               | **Operations (EXTERNAL)**                    |
| Customer orders, confirmations                            | **Customer**                                 |
| Machinery, operators, lowbeds, technicians                | **Suppliers / professionals**                |

***

## Guidebook quality gate — what TRAE could not verify

This guidebook was verified against the repository as follows:

**What TRAE could not verify (requires the owner, provider, legal, finance or field team):**

> The application is ready to be configured and to accept synthetic test documents. Real-KYC readiness additionally requires the external actions above, and in particular a successful `pnpm storage:check` against the intended private object store.

