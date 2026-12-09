# Groundline — Mining Vertical Operation Guide

| Field             | Value                                                                 |
| ----------------- | --------------------------------------------------------------------- |
| **Document**      | `docs/operations/mining-vertical.md`                                  |
| **Scope**         | Mining & quarry equipment mobilisation — the second operating vertical |
| **Migration**     | `20261209094621_add_mining_vertical`                                  |
| **Audience**      | Operators, ops staff, finance/compliance reviewers, and the engineer running the platform |

> Groundline runs **one** platform with **two operating verticals**: construction / heavy-machinery
> mobilisation (the original flow) and **mining** (this document). Mining reuses the existing
> customer, supplier, operator, PDI, lowbed, booking, payment, operations, admin and reporting
> foundations — it does **not** replace them and it does **not** break the construction happy path.
> Every command below is taken from this repository's `package.json` scripts; nothing requires an
> internet search.

***

## 1. What the mining vertical adds

A mining booking flows through the same trusted machinery as construction, extended for
project-based, shift-based, remote-site, safety-sensitive and production-oriented work:

```
Mining project / site request
→ equipment & capability requirements
→ operator / crew requirements
→ site & access requirements
→ compliance & induction checks
→ inspection / PDI
→ mobilisation & lowbed planning
→ shift / project quote
→ customer approval
→ booking & payment (existing escrow architecture)
→ dispatch & site check-in
→ shift operations & production logs
→ downtime, fuel, maintenance & breakdown reporting
→ extensions / change orders
→ completion evidence
→ reconciliation & payout
```

The platform stays the source of truth for quotes, booking changes, confirmations, PDI results,
dispatch times, check-ins, breakdowns, extensions, cancellations, refunds, disputes and completion.
Phone / WhatsApp may be used operationally, but outcomes are recorded back into Groundline.

### Pricing is configurable, never forced

A mining booking records an **explicit pricing basis** — it is never inferred from free text:

| Basis            | Quantity unit          |
| ---------------- | ---------------------- |
| `HOURLY`         | hours                  |
| `DAILY`          | days                   |
| `PER_SHIFT`      | shifts                 |
| `WEEKLY`         | weeks                  |
| `PROJECT`        | 1 (fixed package)      |
| `STANDBY`        | standby hours          |
| `OUTPUT_LINKED`  | production units (needs an explicit unit + rate) |

A mobilisation / remote-site charge is **always its own quote line** — it is never folded into the
machine's daily rate. Output-linked pricing is optional; the construction flow never uses it.

***

## 2. Mining project and site setup

- **Project** — `MiningProject`: name, customer organisation, internal reference, status, dates,
  currency, city, procurement/approval flag, primary / operational / billing contacts, notes and
  operational constraints.
- **Mine site** — `MineSite`: name, address/locality, country/region, coordinates (where present),
  access instructions, restricted-access flag, operating hours / shift windows, emergency contacts,
  induction requirement, PPE array, medical / permit requirements, accommodation / transport /
  connectivity notes, and ownership (`CUSTOMER_OWNED` | `SUPPLIER_OWNED` | `THIRD_PARTY`).
- **Site requirements** — `MineSiteRequirement`: structured records (not one free-text field) with
  `requirementType`, `scope` (SITE / MACHINE / OPERATOR / TECHNICIAN), `isMandatory`, `expiresAt`,
  verification `status`, verifier + timestamp and rejection reason.

Sensitive contact data follows the existing PII masking conventions (see `docs/pii-access-policy.md`).
Documents use the existing object-storage abstraction — never local disk in production.

Create them via the UI at **`/mining/request`** (steps 1–2) or via the API (see §9).

***

## 3. Equipment capability setup

Machines classify for mining **without** breaking construction categories. Each `Machine` carries:

- `availableForMining` (default `false`) and `availableForConstruction` (default `true`), indexed
  together with `status`.
- Mining capability values via the existing `MachineSpecValue` mechanism (`valueNumber` / `valueText`
  / `valueBool`) against shared capability definitions — rated operating weight, engine power, bucket
  capacity, payload, dump height, reach/depth, ground clearance, drill diameter/depth, crusher
  throughput, generator output, terrain & season suitability, safety/site restrictions, hour meter,
  availability, maintenance status, last inspection and next service.

Mining-relevant categories (`MINING_EQUIPMENT_CATEGORIES`) include excavators, bulldozers, wheel
loaders, motor graders, articulated & rigid dump trucks, crushers, screens, drill rigs, water
bowsers, generators, compactors and service/support equipment.

A machine owner states availability (construction only / mining only / both / restricted) by setting
`availableForMining` plus the existing status and rate-card rules. The customer catalogue gains a
mining filter (`GET /v1/mining/equipment`); construction filters are unchanged.

***

## 4. Operator profile & verification setup

Operators keep their existing professional profile and URL. Mining adds a **mining experience**
section (`OperatorMiningExperience`) for equipment categories, machine experience, years of mining /
open-pit / quarry / underground experience, drilling / haulage / loading / crushing / grading /
earthworks experience, site induction history, safety training, licences, medical fitness, preferred
locations, remote-site availability, shift availability and accommodation/travel needs.

Matching (`GET /v1/mining/operators`) considers required equipment class, required experience, region,
remote-site availability, induction/compliance status and existing bookings — and returns an
`eligible` flag plus human-readable `blockers` and `highlights` **without exposing private KYC**.

The customer compares eligible operators in the order builder before approving the booking. Private
documents are never shown in the public directory.

***

## 5. PDI and site-compliance setup

- **PDI** extends the existing inspection workflow with configurable checklists for mine-site
  conditions (identity, hour meter, structure, tyres/tracks, brakes, lights/alarms, emergency stop /
  safety systems, fire suppression, leaks, attachments, guards, reverse alarm/camera, documentation,
  site-specific and pre-start items). Forced-PDI and evidence rules are retained — a booking cannot
  be marked ready for dispatch while mandatory inspection items are incomplete.
- **Compliance** is evaluated by a gate over the applicable `MineSiteRequirement` rows
  (`evaluateComplianceGate`) plus operator eligibility. A provider never appears eligible if a
  required item is missing, expired, rejected or pending review; the reason is shown to authorised
  users. Machine, operator and technician verification reuse the existing KYC/document pathways —
  no new authorisation model.

***

## 6. Lowbed & mobilisation setup

The delivery/lowbed workflow supports origin → destination site, machine dimensions/weight, lowbed
capacity, loading/unloading constraints, route/access restrictions, mobilisation & demobilisation
legs, remote-site travel surcharge, accommodation/crew transport, loading and arrival windows,
standby/waiting time, recovery/emergency mobilisation and demobilisation planning.

The order builder presents each logistics element separately so the customer sees which elements
affect price: equipment hire, operator/crew, PDI/inspection, lowbed/mobilisation, remote-site
logistics, standby allowance, and estimated fees/taxes under the existing pricing rules.

***

## 7. Shift and pricing configuration

- **Shift templates** (`MiningShiftTemplate`): name, start/end time, break minutes, night flag,
  overtime rule, shift premium and maximum scheduled hours.
- **Operational pricing rules** on the booking profile (`MiningBookingProfile`): overtime, standby,
  waiting-time/fuel responsibility, fuel surcharge, remote-site surcharge, accommodation/transport,
  mobilisation, demobilisation, breakdown treatment, replacement equipment, extensions, cancellation
  and weather/force-majeure treatment where the policy set supports it.
- **Change orders / extensions** (`MiningChangeOrder` + `MiningChangeOrderEvent`): original values,
  requested change, requester, reason, new dates/shifts/machines/rates, customer and operations
  approval status, revised quote, payment impact and audit history. An approved booking is never
  silently altered.

Configure shift templates via `POST /v1/mining/shift-templates`; set pricing in the order builder's
**Pricing & shifts** step.

***

## 8. Production & downtime logging

- **Shift logs** (`MiningShiftLog`): date, shift, site, machine, operator/crew, start/end, operating
  hours, idle/standby hours, meter start/end, fuel issued/consumed, production quantity + unit,
  weather, work area, delay reason, breakdown status, maintenance status, safety-incident flag,
  handover notes and supervisor approval.
- **Production records** (`MiningProductionRecord`): date, quantity **with an explicit unit**
  (tonnes, m³, metres drilled, loads, cycles). A numeric value is never accepted without a unit where
  output-linked pricing or reporting depends on it.
- **Downtime & maintenance** (`MiningDowntimeRecord`): planned/unplanned, fault description,
  severity, start/end, duration, affected machine, site, operator report, ops acknowledgement,
  technician assignment, replacement decision, customer notification, resolution evidence and
  approval/dispute status. Downtime feeds utilisation and cost reporting; a machine recorded
  unavailable is never counted as available.

Record these from the booking workspace at **`/mining/bookings/<id>`**.

***

## 9. Mining API surface

All routes are versioned under `/v1/mining`, permission-gated, cursor-paginated on lists, and enforce
validation in the service layer:

| Area                | Routes |
| ------------------- | ------ |
| Projects            | `POST/GET /v1/mining/projects`, `GET/PATCH /v1/mining/projects/:id` |
| Sites               | `POST/GET /v1/mining/projects/:projectId/sites`, `GET/PATCH /v1/mining/sites/:id` |
| Requirements        | `POST/GET /v1/mining/sites/:siteId/requirements`, `POST /v1/mining/requirements/:id/verify` |
| Shift templates     | `POST/GET /v1/mining/shift-templates` |
| Equipment filter    | `GET /v1/mining/equipment` |
| Operator matching   | `GET /v1/mining/operators` |
| Quote preview       | `POST /v1/mining/quote` |
| Bookings            | `POST/GET /v1/mining/bookings`, `GET /v1/mining/bookings/:id` |
| Shift logs          | `POST/GET /v1/mining/bookings/:id/shift-logs` |
| Production          | `POST/GET /v1/mining/bookings/:id/production` |
| Operational events  | `POST/GET /v1/mining/bookings/:id/events` |
| Downtime            | `POST/GET /v1/mining/bookings/:id/downtime`, `PATCH /v1/mining/downtime/:id`, `GET /v1/mining/downtime` |
| Change orders       | `POST/GET /v1/mining/bookings/:id/change-orders`, `POST /v1/mining/change-orders/:id/decision` |
| Compliance          | `GET /v1/mining/compliance` |
| Dashboards          | `GET /v1/mining/dashboards/{customer,operations,finance,machine-owner,operator,technician}` |

**Permissions** (colon-style, reusing the existing RBAC): `mining:read`, `mining:project`,
`mining:operate`, `mining:manage`, `mining:approve`. The operations and finance dashboards require
`mining:manage`; the customer / machine-owner / operator / technician dashboards are self-scoped and
need only `mining:read`.

***

## 10. Mining dashboard definitions

Each board states its unit and time period — no bare numbers.

- **Customer** — active projects, active bookings, upcoming shifts, machine/operator assignments,
  open change orders, open breakdowns, production summary (by unit), downtime summary, outstanding
  approvals, quote & payment pipeline (last 30 days).
- **Machine owner** — mining-eligible machines, availability, current site assignments, operating
  hours, utilisation %, maintenance due, downtime, pending approvals/documents.
- **Operator** — eligible assignments, upcoming shifts, check-ins, shift logs, completed assignments.
- **PDI technician** — assigned inspections, checklist completion, approval status.
- **Operations** — active sites, mobilisations in progress, machines on site, shift status, missing
  check-ins, breakdowns, open maintenance, compliance blockers, delayed jobs, extension requests,
  completion exceptions.
- **Finance** — customer funds held, equipment-hire / mobilisation / standby revenue, revenue by
  pricing basis, utilisation, operating hours, downtime, cost per operating hour, cost per shift.

Open them at **`/mining/dashboard`** (a board only appears for roles that may see it).

***

## 11. Homepage & public messaging

The homepage keeps the construction value proposition and call to action ("Build a machinery
order"), and adds a visible **Mining equipment and site mobilisation** section with a
**Plan a mining mobilisation** call to action that routes to `/mining/request`. Page metadata, social
preview text and accessible labels describe both verticals. No internal details or private provider
information is exposed in public metadata.

***

## 12. Environment variables

The mining vertical adds **no new required environment variables** — it reuses the existing
configuration. Consult `.env.example` and `docs/operations/environment-matrix.md`. Key variables that
govern local vs presentation vs production behaviour:

- `APP_ENV`, `NODE_ENV`, `APP_MODE`
- `DATABASE_URL`
- `OBJECT_STORAGE_DRIVER` (+ S3 settings when `s3`)
- `PAYMENTS_PROVIDER`, `PAYOUTS_PROVIDER`
- `NOTIFICATIONS_PROVIDER`, `OTP_DEV_ECHO`
- `GEO_PROVIDER`
- `METRICS_TOKEN`, `JWT_SECRET`

> Do **not** expose server-only secrets through `NEXT_PUBLIC_*` variables. Mining features use the
> existing authentication and authorisation — they never bypass it.

***

## 13. Exact local commands

Run from the repository root.

```bash
# 1. Start the embedded PostgreSQL (port 5433)
pnpm db:start

# 2. Check migration status (expect: "Database schema is up to date")
pnpm db:migrate:status

# 3. Apply migrations (idempotent; applies 20261209094621_add_mining_vertical if pending)
pnpm db:migrate:deploy

# 4. Seed reference data (idempotent — mining project, site, structured
#    requirements, shift templates, mining machines, operator profiles,
#    lowbed & PDI technician profiles and a compliance blocker)
pnpm db:seed

# 4b. Optional — also seed live mining demo operations (an active booking with
#     shift / production / downtime records, an open change order and a
#     completed operation). This is opt-in, exactly like the demo personas: a
#     routine `pnpm db:seed` must NOT pre-create a non-terminal booking, because
#     that would hold the shared demo lowbed / technician and consume the pilot's
#     concurrent-booking cap.
SEED_DEMO_PERSONAS=true pnpm db:seed

# 5. Start the API (port 4000) — terminal A
pnpm dev:api

# 6. Start the worker — terminal B (optional for a demo)
pnpm dev:worker

# 7. Start the web app (port 3000) — terminal C
pnpm dev:web

# 8. Full verification
pnpm verify

# 9. Smoke test (API + web must be running)
pnpm smoke
```

Web mining routes: `/mining` (console), `/mining/request` (order builder), `/mining/dashboard`
(dashboards), `/mining/bookings/<id>` (booking workspace).

### Test commands

```bash
pnpm --filter @abuja/api test          # unit + e2e
pnpm --filter @abuja/api test:unit     # unit only
pnpm --filter @abuja/api test:e2e      # e2e only (spins its own embedded PG on port 5455)
pnpm typecheck && pnpm typecheck:test
pnpm --filter @abuja/web typecheck
pnpm --filter @abuja/web build         # production web build
```

***

## 14. Presentation / demo limitations

- Synthetic mining records are clearly labelled `(Synthetic)` and use the existing seed/demo
  mechanisms. They are separated from real records by their deterministic ids and labels. The
  seed's flat reference data (project, site, requirements, shift templates, machines, operator
  profiles) is always created; the **live demo operations** (active/completed bookings and their
  shift, production, downtime and change-order records) are **opt-in** via
  `SEED_DEMO_PERSONAS=true`, so a routine seed never creates a live booking that reserves shared
  resources or consumes the pilot concurrency cap.
- In **presentation mode** (`APP_MODE=presentation`) storage, payments and notifications are forced
  to synthetic adapters — no real document upload, no live charge, no payout, no outbound message.
  AWS/S3 is not a mandatory dependency in that mode.
- Mining demo credentials are **not** added to production authentication. Do not reintroduce demo
  auth into production.
- Mining features do not bypass authentication or authorisation.

## 15. Production limitations & remaining provider configuration (**EXTERNAL ACTION**)

These are provider/legal/operational tasks, not code gaps:

- **PostgreSQL** — managed, HA, backed up; point `DATABASE_URL` at it and run `pnpm db:migrate:deploy`.
- **Object storage** — private S3-compatible bucket; `OBJECT_STORAGE_DRIVER=s3` + credentials; run
  `pnpm storage:check`. Mining PDI/compliance evidence must never be written to local disk in prod.
- **SMS / OTP provider** — live credentials; `OTP_DEV_ECHO=false`.
- **Email provider** — live credentials.
- **WhatsApp provider** (if used) — live credentials for participant confirmations.
- **Payment provider** — live keys; verify webhook secrets.
- **Payout provider** — live keys; confirm the release/dual-control policy.
- **Error monitoring** — DSN + alerting.
- **Logging** — structured log shipping.
- **Backups** — automated + restore drill (see `docs/operations/backup-and-restore.md`).
- **Domain & TLS** — DNS + certificates.
- **Compliance & legal** — mining-specific site-safety, medical-fitness and data-processing review
  with qualified counsel before onboarding real mining customers or suppliers.

Until the provider checklist above is complete, the mining vertical is a supervised **synthetic**
demonstration only — see the final go/no-go in the implementation report.
