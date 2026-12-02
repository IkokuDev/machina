# Controlled Pilot — Dated Readiness Baseline

> Date: **2026-12-02** · Stage: **entry to controlled Abuja pilot**
> Governing brief: *Controlled Pilot Launch and Commercial Validation* (§2 baseline freeze).
> Companion artefacts: [gap-report.md](./gap-report.md),
> [pilot-scale-gap-report.md](./pilot-scale-gap-report.md),
> [pilot-decision-register.md](../operations/pilot-decision-register.md).

This is the frozen, dated starting point for the pilot stage. It records the
exact repository state and the exact result of every verification command, so a
later regression can be compared against a fixed reference.

---

## 1. Repository state

| Item | Value |
| --- | --- |
| Branch | `main` |
| HEAD | `1d5aa837953eb8d0ffbc9a5a652a8376db13b125` — "feat: add flags, geospatial, check-in, pilot tooling" |
| Working tree | **not clean** — see §5 (uncommitted Workstream L + P0 hardening) |
| Node | `v26.13.1` (engine ≥ 22) |
| pnpm | `12.21.0` |
| Migrations | **12** (`20261130164921_init` … `20261202050000_add_cursor_pagination_indexes`) |
| Backend route modules | **19** (registered in `apps/api/src/app.ts`) |
| Web routes | **16** custom (`/`, `/book`, `/checkin`, `/confirm/[token]`, `/dashboard`, `/directory`, `/login`, `/ops` + 7 `ops/*`, `/partners`) |
| Ops runbooks | 18 under `docs/operations/` |

## 2. Verification results (run 2026-12-02)

| Command | Result |
| --- | --- |
| `pnpm generate` | Prisma Client **v6.19.3** generated ✓ |
| `pnpm prisma:validate` | schema **valid** ✓ (new gate) |
| `pnpm typecheck` | **4/4 packages pass** ✓ |
| `pnpm typecheck:test` | **pass** ✓ (new gate — the 6 prior errors are fixed, §4) |
| `pnpm --filter @abuja/api test:unit` | **92/92 pass** (12 suites) ✓ |
| `pnpm --filter @abuja/api test:e2e` | **35/35 pass** (6 files, own embedded Postgres) ✓ |
| `pnpm build` | API (tsup, incl. `dist/worker.js`) + web (Next.js, 17 routes) clean ✓ |
| `pnpm smoke` (against live `tsx` dev API) | **5/5 probes pass** ✓ |

Smoke detail: liveness `ok (appEnv=local)` · readiness `ready` (database, maps,
notifications, payments, queue, storage, worker) · root `abuja-machinery-api` ·
anonymous admin `401` as expected · public catalogue `2xx`.

## 3. `pnpm verify` — now the single local gate

`pnpm verify` was previously `generate → typecheck → test → build`, which
**silently skipped the test-config typecheck**. It is now:

```
pnpm generate && pnpm prisma:validate && pnpm typecheck && pnpm typecheck:test && pnpm --filter @abuja/api test && pnpm build
```

Every step is `&&`-chained, so the command exits non-zero on the first failure
(fail reliably). A new `validate` script was added to `@abuja/db` and a root
`typecheck:test` script was added. `test` itself runs unit **then** e2e.

## 4. The known `typecheck:test` failure — fixed

Six `TS2532: Object is possibly 'undefined'` errors in
[`apps/api/test/unit/pilot.test.ts`](file:///home/Sarugami/Documents/ProjectX/apps/api/test/unit/pilot.test.ts)
were the only red in the tree. Cause: `tsconfig.base.json` sets
`noUncheckedIndexedAccess: true`, and the scorecard assertions indexed
`scorecard.items[0]` / `[1]` directly. Fixed by making the six accesses
null-safe (`items[0]?.met`, `items[0]?.actual`). No behaviour change — the
asserted values are unchanged; `tsc -p tsconfig.test.json --noEmit` now exits 0.

`pnpm --filter @abuja/api typecheck:test` is now wired into `pnpm verify`, so this
class of drift cannot recur unnoticed.

## 5. Working tree — freeze caveat (action required)

`git status` is **not clean**. The tree carries the delivered-but-uncommitted
pilot-to-scale work:

- **P0 production hardening** (env `TRUST_PROXY`/`WEBHOOK_MAX_BYTES`, health
  maps/worker, `scripts/smoke.mjs`, `scripts/backup-restore-drill.sh`,
  `incident-response.md`, readiness checklist + matrix).
- **Workstream L** (pagination, `lib/cache.ts`, 2 index migrations, load
  harness, `performance.md`).

Until these are committed, the baseline is **verified but not frozen**. Freezing
requires a single commit (or series) so the pilot HEAD is reproducible. This is
a decision for the operator; no commit was made here.

## 6. Provider adapters and environment posture (§2.6)

| Adapter | Driver in local `.env` | Live driver | Sandbox-verified? |
| --- | --- | --- | --- |
| Payments | `mock` | `paystack` | ❌ (P1 §4) |
| Notifications | `console` | `twilio` | ❌ (P1 §4) |
| Object storage | `local` (default) | `s3` | ❌ (P1 §4) |
| Geospatial | `manual` | `google` / `mapbox` | ❌ (P1 §4) |
| SMS fallback | disabled (no secret) | signed webhook | ✅ e2e (412/400/happy/dup) |

**Local dev profile (`.env`):** `APP_ENV` unset → `local`; `NODE_ENV=development`;
`PAYMENTS_PROVIDER=mock`; `NOTIFICATIONS_PROVIDER=console`; local storage;
`OTP_DEV_ECHO=true`; placeholder `JWT_SECRET`; localhost CORS. This is correct
for a developer machine.

**Guard rails ([`env.ts`](file:///home/Sarugami/Documents/ProjectX/apps/api/src/env.ts#L173-L189)):** with `APP_ENV=production` (or `NODE_ENV=production`) the
process **refuses to boot** on placeholder `JWT_SECRET`, `OTP_DEV_ECHO=true`,
localhost CORS, non-HTTPS `API_PUBLIC_URL`, `PAYMENTS_PROVIDER=mock`,
`NOTIFICATIONS_PROVIDER=console`, or `OBJECT_STORAGE_DRIVER=local`, and on a
missing credential for any selected live provider.

**Finding — the pilot environment profile is not yet defined.** No staging or
production env file exists. Note the asymmetry: the mock/console/local blocks are
**production-only**. Under `APP_ENV=staging` only *missing provider credentials*
are fatal — `mock`/`console`/`local` are permitted with warnings. Therefore the
pilot **must** be deployed with `APP_ENV=production` (or an explicit, reviewed
staging policy), otherwise a mock provider could run in the pilot unnoticed.
This is recorded as a P0 decision (see decision register DR-01).

## 7. What this baseline does *not* cover

Not yet done (subsequent milestones of the brief): the P0 decision register
approvals, live-provider sandbox validation (§4), container image + CD pipeline
(§5), error-tracking/tracing + incident tabletop (§6), forced-PDI automation +
scheduled scorecard + geospatial calibration (§7), booking-level unit economics
(§8), and the pilot protocol run (§§9–10).

## 8. Readiness verdict

**Technically ready to begin the controlled pilot's *preparation* milestones.** The
main verification path is fully green **and** the previously-red test-config
typecheck is fixed and now guarded. Two gates remain before live bookings:
(a) freeze the baseline by committing the uncommitted work, and (b) resolve the
P0 human decisions and pin the pilot environment profile to `production`.

Ready for next stage: **yes for P0 decisions + provider sandbox validation; not
yet for live money.**
