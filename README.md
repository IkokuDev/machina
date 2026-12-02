<div align="center">

# 🏗️ Abuja Heavy Machinery Platform

**An operations-enabled marketplace for heavy machinery rental in Abuja FCT and satellite corridors (Gwagwalada, Kuje, Bwari, Lugbe/Sabon Lugbe, Kubwa).**

*A coordination engine for the scarce resources of the machine economy: machine, operator, lowbed, and PDI technician — one transparent price, verified supply, escrow-backed settlement, and dispatch evidence.*

Modular monorepo · Node.js 22 · TypeScript · PostgreSQL (Prisma) · Fastify + Next.js

</div>

---

## 📑 Table of Contents

- [What This Is](#-what-this-is)
- [Why It's Different](#-why-its-different)
- [Architecture at a Glance](#-architecture-at-a-glance)
- [Feature Map](#-feature-map)
- [Tech Stack](#-tech-stack)
- [Repository Layout](#-repository-layout)
- [Getting Started](#-getting-started)
- [Command Reference](#-command-reference)
- [Environments & Configuration](#-environments--configuration)
- [Testing, CI, and CD](#-testing-ci-and-cd)
- [Documentation Hub](#-documentation-hub)
- [Roadmap](#-roadmap)

---

## 🧭 What This Is

Heavy machinery moves bodies. Mobilisation moves equipment between sites. Between the two,
there's a coordination problem: four scarce resources (machines, operators, lowbed carriers,
and PDI technicians) must be matched to a booking in the right corridor, at the right time,
with verified supply and auditable evidence.

This repository is the **MVP of that coordination engine**, built as a **modular monolith**
with clean domain boundaries. It is deliberately *not* a directory — it's a workflow engine
where booking, payment, dispatch, inspection and payout are connected state machines.

- **Five-step machine package configurator** (session-persistent quote → availability →
  ping-to-confirm → booking hold/confirm → payment + escrow)
- **12-step dispatch milestone chain** from confirmed to rental active
- **Escrow-backed settlement** with dual control: payouts/refunds at or above the threshold
  must be approved by a *different* user
- **Controlled pilot** with hard caps (concurrent booking limit, verified suppliers only)
  and a pilot scorecard exit gate

## 🔥 Why It's Different

Most marketplaces stop at a catalogue. This platform ties the *whole value chain* together:

| | Many apps | This platform |
|---|---|---|
| Machine | rented on a site | reserved as a scarce resource with availability blocks and holds |
| Operator | hired ad hoc | verified profiles with certificates, competencies and daily rates |
| Lowbed | often forgotten | capacity, routes and rates per lowbed provider |
| PDI | optional | forced above a configurable value threshold, with pass/fail checklist + evidence |
| Money | ad hoc | escrow ledger, refunds, dual control, itemized invoices and payout visibility |
| Dispatch | manual | milestone chain with operator check-ins, hour-meter + optional GPS evidence |
| Offline | n/a | SMS / webhook check-ins that sync later and are flagged `lateSync` for review |
| Ops | n/a | admin command centre: verification queues, orchestration board, observability, RBAC audit trail |

Every sensitive action records **actor, timestamp, old value, new value, reason, source
channel**.

## 🏛️ Architecture at a Glance

```mermaid
flowchart TD
    subgraph CLIENTS["Clients (web, WhatsApp/SMS)"]
        WEB["Next.js web app<br/>(book / checkin / confirm / ops / dashboard)"]
        SMS["WhatsApp / SMS<br/>(Twilio, console)"]
    end

    subgraph API["API — Fastify modular monolith (apps/api)"]
        PL["Cross-cutting plugins<br/>auth · RBAC · audit · flags · errors ·<br/>metrics · tracing · prisma · jobs"]
        M["Domain modules (17)<br/>identity · locations · catalogue · machines · supply<br/>directory · quotes · bookings · operations<br/>payments · reporting · jobs · admin ·<br/>flags · pilot · observability"]
        CORE["Shared lib<br/>pricing engine · payout policy · geo (manual/google/mapbox)<br/>offline check-in sync · object storage<br/>notifications · expiry sweeps · pagination"]
    end

    DB[("PostgreSQL<br/>(Prisma, migrations in packages/db)")]
    QUEUE[("Background job queue<br/>(DB-backed background_job)")]
    S3["Object storage (local or S3-compatible)"]

    WEB -->|HTTP/REST + JWT| API
    SMS -->|webhook / form-encoded| API
    API --> DB
    API --> QUEUE
    API --> S3

    classDef api fill:#eef,stroke:#66f
    class API,M,CORE,PL api
```

**Cross-cutting concerns** are extracted into plugins (`apps/api/src/plugins/`): auth,
RBAC, audit, feature flags, error handling, metrics, tracing, Prisma and the background-job
runtime. **Domain rules** live in pure lib code (`apps/api/src/lib/`) so they can be unit
tested without a database.

## ✨ Feature Map

### Customers & suppliers
- Phone/OTP verification, roles, RBAC with organisation-level tenancy
- Supplier onboarding with KYC/business verification and compliance document expiry sweeps
- Machine listings with specs, attachments, rate cards, availability blocks, owner-lock rules
- Operator profiles (certificates, competencies, daily rates, service areas) and lowbed
  profiles (capacity, routes, rates, availability)
- Geospatial addresses with manual gazetteer/haversine routing, or Google Maps/Mapbox with keys

### Quotations & bookings
- Five-step configurator (stateful, session-persistent quote)
- Multi-resource availability check (machine + operator + lowbed + PDI simultaneously)
- Ping-to-confirm flows and booking state machine (holds, confirmations)
- Itemized invoices, dual-control escrow, refunds, payout visibility

### Field operations
- PDI assignment, checklist, pass/fail, photo/video evidence upload
- Dispatch milestone chain (12 steps) with operator daily check-in (weak connectivity), hour-meter
  + optional GPS/geofence evidence
- Breakdown, replacement, cancellation and dispute workflows

### Offline & messaging
- Offline check-in capture and sync via SMS/webhook (HMAC-signed inbound webhook), with
  `lateSync` flagging for review
- Notifications via Twilio (WhatsApp Business + SMS) or console in dev
- Payments via Paystack webhooks (raw-body signature verification) or mock

### Observability & ops
- Prometheus `/metrics` (token-gated scrape), operational board for platform staff,
  alert webhook (HMAC-signed), Sentry-class error tracking (signed), request correlation IDs
- Background jobs: expiry timers, notifications, document sweeps, alert evaluation, KPI
  aggregation — DB-backed, restart-safe, independently scalable via a dedicated worker process
- Admin command centre: orchestration board, verification queues, reports, audit log

### Pilot controls (pure, auditable)
- Concurrent booking cap, verified-supplier requirement, forced PDI above a configurable
  value threshold, and pilot scorecard targets (verified entities, response < 15 min,
  dispatch on time, no unapproved releases).

## 🧰 Tech Stack

| Layer | Choice |
|---|---|
| Monorepo manager | pnpm 12 workspaces |
| API | Node 22, TypeScript, Fastify 5, Zod validation |
| Web | Next.js 15 (App Router) + React 19 |
| Database | PostgreSQL + Prisma (migrations) |
| Queue | DB-backed background job queue (in-process worker or dedicated process) |
| Object storage | local driver (dev) or S3-compatible (R2 / MinIO / AWS S3) |
| Notifications | Twilio (WhatsApp/SMS) or console |
| Payments | Paystack (webhooks) or mock |
| Geospatial | manual / google / mapbox |
| CI | GitHub Actions (typecheck, unit + e2e, build, audit) |
| CD | GHCR images, staging rollout, production promotion gated by required reviewers |

## 📁 Repository Layout

```
apps/
  api/          # Fastify API — modular monolith, domain modules, cross-cutting plugins
  web/          # Next.js frontend (customer, supplier, field, ops screens)
packages/
  db/           # Prisma schema, migrations, seed, dev-db helper
  shared/       # @abuja/shared — errors, ids, RBAC, states, analytics
docs/           # Operations, audit and runbooks (ci-cd, deployment, observability, …)
scripts/        # smoke test, load test, perf targets, SQL query plans
.github/       # CI (ci.yml) and CD (cd.yml, build & push images, staging then production)
```

Domain modules under `apps/api/src/modules/`: identity, locations, catalogue, machines,
supply, onboarding, directory, quotes, bookings, operations, audit, payments, reporting,
jobs, admin, flags, pilot, observability.

## 🚀 Getting Started

### Prerequisites

- Node.js ≥ 22
- pnpm 12 (`corepack enable` or `npm i -g pnpm@12`)
- Docker (only for production-style compose runs)

### Quick start

```bash
# 1. Install dependencies (frozen lockfile)
pnpm install

# 2. Create the environment file from the template
cp .env.example .env

# 3. Generate the Prisma client
pnpm generate

# 4. Start the local database (embedded PostgreSQL, port 5433)
pnpm db:start

# 5. Seed
pnpm db:seed

# 6. Run everything in watch mode
pnpm dev:api        # API on http://localhost:4000
pnpm dev:worker     # background worker (optional if API embeds one)
pnpm dev:web        # web on http://localhost:3000
```

### Verify the stack

```bash
pnpm verify      # generate → validate schema → typecheck → tests → build
pnpm test        # unit + e2e for all workspaces
pnpm smoke       # smoke test
pnpm typecheck
```

### Production-style run (compose)

```bash
export REGISTRY=ghcr.io/<owner>/<repo>
export IMAGE_TAG=<git-sha>
docker compose pull && docker compose up -d --remove-orphans
```

`docker-compose.yml` runs the stateless `api`, `worker` and `web` images against a managed
PostgreSQL and an S3-compatible bucket (the database is deliberately not containerised).

## 🛠 Command Reference

| Command | What it does |
|---|---|
| `pnpm dev:api` | API in watch mode (needs root `.env`) |
| `pnpm dev:worker` | Worker in watch mode |
| `pnpm dev:web` | Next.js dev server |
| `pnpm db:start` / `db:stop` | Embedded Postgres (dev only) |
| `pnpm db:migrate` / `db:migrate:deploy` | Migrations (dev / deploy) |
| `pnpm db:status` / `db:seed` / `db:reset` | Migrations status, seed, reset |
| `pnpm generate` | Prisma client generation |
| `pnpm verify` | Full verification chain (generate, schema, typecheck, tests, build) |
| `pnpm typecheck` / `typecheck:test` | Type-check all / API tests |
| `pnpm test` | All workspace tests (unit + e2e) |
| `pnpm smoke` / `loadtest` / `perf:check` | Smoke, load, perf target checks |
| `pnpm --filter @abuja/db migrate:deploy` | Apply migrations forward |
| `pnpm --filter @abuja/api test:bundle` | API bundle integrity check |

## ⚙️ Environments & Configuration

Copy `.env.example` to `.env` at the repo root. The API validates the environment at
startup with Zod and fails fast on misconfiguration; production boot checks add hard rules
(e.g. no mock payments, no `local` object storage, no localhost CORS origins).

Key switches:

| Variable / setting | Purpose |
|---|---|
| `APP_ENV` | `local` / `staging` / `production` deployment profile |
| `DATABASE_URL` | PostgreSQL connection string |
| `OBJECT_STORAGE_DRIVER` | `local` (dev) or `s3` (R2/MinIO/AWS) |
| `PAYMENTS_PROVIDER` | `paystack` or `mock` |
| `NOTIFICATIONS_PROVIDER` | `twilio` or `console` |
| `GEO_PROVIDER` | `manual` (default) / `google` / `mapbox` |
| `METRICS_ENABLED` / `METRICS_TOKEN` | Prometheus scrape opt-in + optional bearer token |
| `TRUST_PROXY` | `true`/`false`/CIDR allow-list for proxy topology |
| `SMS_WEBHOOK_SECRET` | HMAC secret gating the inbound SMS check-in webhook |
| `FINANCE_APPROVAL_THRESHOLD_MINOR` | Dual-control threshold (₦500,000 by default) |
| `JOBS_WORKER_ENABLED` | `false` + dedicated worker process when scaling workers |

Templates: `.env.example`, `.env.staging.example`, `.env.production.example`.

## 🧪 Testing, CI, and CD

CI (`.github/workflows/ci.yml`) runs on push/PR to `main`: install, schema validation,
typecheck, unit tests, e2e tests (embedded PostgreSQL, real migrations + seed + HTTP stack),
production build, and a dependency audit (fails on high/critical).

CD (`.github/workflows/cd.yml`) triggers on green CI: build & push images to GHCR
(`api`, `web`), roll out to **staging**, smoke-test, then promote the *same image tag* to
**production** — gated by required reviewer approval in the GitHub `production` environment.
Migrations run forward (`migrate:deploy`) before rollout.

## 📚 Documentation Hub

- [CI/CD runbook](docs/operations/ci-cd.md)
- [Deployment runbook](docs/operations/deployment-runbook.md)
- [Background jobs](docs/operations/background-jobs.md)
- [Observability](docs/operations/observability.md)
- [Offline & SMS](docs/operations/offline-and-sms.md)
- [Feature flags](docs/operations/feature-flags.md)
- [Geospatial](docs/operations/geospatial.md)
- [Object storage](docs/operations/object-storage.md)
- [Secrets & configuration](docs/operations/secrets-and-configuration.md)
- [Environment matrix](docs/operations/environment-matrix.md)
- [Unit economics](docs/operations/unit-economics.md)
- [Pilot decision register](docs/operations/pilot-decision-register.md)
- [Pilot runbook](docs/operations/pilot-runbook.md)
- [Admin command centre](docs/operations/admin-command-centre.md)
- [Backup & restore](docs/operations/backup-and-restore.md)
- [Performance](docs/operations/performance.md)
- [Incident response](docs/operations/incident-response.md)
- [Dependency health](docs/operations/dependency-health.md)
- [Production readiness checklist](docs/operations/production-readiness-checklist.md)
- [UX audit](docs/audit/ux-audit.md)
- [Pilot readiness report](docs/audit/pilot-readiness-report.md)
- [Pilot scale gap report](docs/audit/pilot-scale-gap-report.md)
- [Gap report](docs/audit/gap-report.md)

## 🗺 Roadmap

Planned workstreams (see `abuja-heavy-machinery-dev-plan.md` for the full plan): pilot
expansion and scale hardening, launch prep (native delivery stays out of scope for v1),
and continuous improvement of the coordination engine.

---

<div align="center">

Built for Abuja. Modular by design, pilot-hardened, audit-first.

</div>
