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
| HEAD | `e1ae71d` — "feat: add operator professional profiles and signup flow features" |
| Working tree | **clean** — frozen baseline; tagged `pilot-baseline-2026-12-02` (see §10) |
| Node | `v26.13.1` (engine ≥ 22) |
| pnpm | `12.21.0` |
| Migrations | **13** (`20261130164921_init` … `20261202104158_operator_professional_profiles`) |
| Backend route modules | **19** (registered in `apps/api/src/app.ts`) |
| Web routes | **18** custom (`/`, `/book`, `/checkin`, `/confirm/[token]`, `/dashboard`, `/directory`, `/login`, `/operators/[id]`, `/ops` + 7 `ops/*`, `/partners`, `/signup`) |
| Ops runbooks | 19 under `docs/operations/` |

## 2. Verification results (run 2026-12-02)

| Command | Result |
| --- | --- |
| `pnpm generate` | Prisma Client **v6.19.3** generated ✓ |
| `pnpm prisma:validate` | schema **valid** ✓ (new gate) |
| `pnpm typecheck` | **4/4 packages pass** ✓ |
| `pnpm typecheck:test` | **pass** ✓ (new gate — the 6 prior errors are fixed, §4) |
| `pnpm --filter @abuja/api test:unit` | **92/92 pass** (12 suites) ✓ |
| `pnpm --filter @abuja/api test:e2e` | **55/55 pass** (9 files, own embedded Postgres) ✓ |
| `pnpm build` | API (tsup, incl. `dist/worker.js`) + web (Next.js, 19 routes) clean ✓ |
| `pnpm smoke` (against live `tsx` dev API) | **5/5 probes pass** ✓ |

Re-run 2026-12-02 (post UX-correction): `pnpm verify` exits **0** end-to-end in
**321s** (5m21s). Test counts moved from 35→**55** e2e and hold at **92** unit
after the two new suites in §9.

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

## 5. Baseline freeze — reconciliation and freeze record

**Reconciliation (2026-12-02).** The task brief stated the working tree carried
"delivered but uncommitted work", and an earlier revision of this report recorded
`HEAD=a42891b` with a dirty tree. Inspection at freeze time found the tree
**clean** at `HEAD=e1ae71d` — the P0 hardening, Workstream L, and UX-correction
work have since been committed together as *"feat: add operator professional
profiles and signup flow features"*. Substantive repo facts match the supplied
readiness report (92 unit, 55 e2e across 9 files, 13 migrations, 19 route
modules, 19 runbooks, 18 custom web pages = 19 routes). The only divergence was
the stale "dirty tree" note; there was no uncommitted work to reconcile. Proceeded.

The frozen baseline contains:

- **P0 production hardening** (env `TRUST_PROXY`/`WEBHOOK_MAX_BYTES`, health
  maps/worker, `scripts/smoke.mjs`, `scripts/backup-restore-drill.sh`,
  `incident-response.md`, readiness checklist + matrix).
- **Workstream L** (pagination, `lib/cache.ts`, 2 index migrations, load
  harness, `performance.md`).
- **UX-correction workstream** (operator professional profiles migration
  `20261202104158_operator_professional_profiles`, directory/onboarding/profile
  changes, web sign-up + order-builder pages, and the two e2e suites in §9).

Freeze artefact: annotated tag **`pilot-baseline-2026-12-02`** (§10). The pilot
must not be deployed from an uncommitted or unverified tree.

## 6. Provider adapters and environment posture (§2.6)

| Adapter | Driver in local `.env` | Live driver | Sandbox-verified? |
| --- | --- | --- | --- |
| Payments | `mock` | `paystack` | ⚠️ contract-tested, live pending (§11) |
| Notifications | `console` | `twilio` | ⚠️ contract-tested, live pending (§11) |
| Object storage | `local` (default) | `s3` | ⚠️ facade tested, live bucket pending (§11) |
| Geospatial | `manual` | `google` / `mapbox` | ⚠️ contract-tested, live key pending (§11) |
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
approvals, the **live** half of provider sandbox validation (§3 — contract-level
coverage is now in place, §11), container image + CD pipeline
(§5), error-tracking/tracing + incident tabletop (§6), forced-PDI automation +
scheduled scorecard + geospatial calibration (§7), booking-level unit economics
(§8), and the pilot protocol run (§§9–10).

## 8. Readiness verdict

**Technically ready to begin the controlled pilot's *preparation* milestones.** The
main verification path is fully green **and** the previously-red test-config
typecheck is fixed and now guarded. Gate (a) — freezing the baseline — is now
**done** (§5). One gate remains before live bookings: resolve the P0 human
decisions and pin the pilot environment profile to `production` so no mock
provider can run live.

Ready for next stage: **yes for P0 decisions + provider sandbox validation; not
yet for live money.**

## 9. UX-correction workstream — regression suites (same date)

The *UX and Product Correction* brief (sign-up, custom equipment order builder,
professional operator profiles) added two self-contained e2e suites that lock
the new experience **without touching the transaction engine** (the brief's
"do not rebuild booking, payment, PDI, dispatch, or the ledger" constraint). See
the read-only findings in [ux-audit.md](./ux-audit.md).

| Suite | Tests | Locks |
| --- | --- | --- |
| [`operator-profiles.test.ts`](file:///home/Sarugami/Documents/ProjectX/apps/api/test/e2e/operator-profiles.test.ts) | 7 | §5/§6/§7 professional profile; verification-gated publication (Draft → Verified → Published); suspended and lapsed-credential operators withheld from the directory; §5.4 customer-safe projection (no phone, ID documents or admin notes); §5.1 rating floor (no rating until ≥ 3 completed jobs); §8 funnel events. |
| [`order-builder.test.ts`](file:///home/Sarugami/Documents/ProjectX/apps/api/test/e2e/order-builder.test.ts) | 7 | §3 persistent five-step configurator and step state; owner-mandate operator rule; delivery-distance pinning (provider vs manual override); itemised final-price internal consistency; expired-quote immutability. |

Writing these suites surfaced and drove fixes for two genuine defects:

1. **Directory detail endpoint leaked lapsed-credential operators** — the list
   withheld them but `GET /v1/directory/operators/:id` did not. Fixed in
   [`directory/routes.ts`](file:///home/Sarugami/Documents/ProjectX/apps/api/src/modules/directory/routes.ts).
2. **Builder rendered `undefined` for quote issues** — the web client typed
   `QuoteView.issues` as `{ code, message }[]` while the API returns `string[]`.
   Fixed in [`api.ts`](file:///home/Sarugami/Documents/ProjectX/apps/web/src/lib/api.ts)
   and [`book/page.tsx`](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/book/page.tsx).

The §8 analytics funnel is fully wired: server-side (`sign_up_completed`,
`operator_profile_viewed`, `operator_credential_submitted`,
`operator_profile_completed`, `operator_profile_published`, `booking_completed`)
and client-side via the `/v1/analytics/events` allowlist. The full `pnpm verify`
gate (§2) is green with both suites included.

## 10. Freeze record

| Item | Value |
| --- | --- |
| Baseline commit | `e1ae71d` ("feat: add operator professional profiles and signup flow features") |
| Annotated tag | **`pilot-baseline-2026-12-02`** |
| Verification command | `pnpm verify` → exit **0**, **321s** |
| Smoke | `pnpm smoke` against live `tsx` dev API → **5/5** |
| Verified by | TRAE (automated gate) |
| Date | 2026-12-02 |

To reproduce the frozen baseline exactly:

```bash
git fetch --tags
git checkout pilot-baseline-2026-12-02
pnpm install --frozen-lockfile
pnpm db:start && pnpm db:migrate:deploy && pnpm db:seed
pnpm verify
pnpm dev:api &   # then: pnpm smoke
```

## 11. Provider sandbox validation (§3)

The *Comprehensive TRAE Execution Prompt* §3 requires repeatable sandbox tests
per provider. The adapters now expose **additive** injection seams (a `baseUrl`
and timeout on the Paystack and maps adapters, an injectable client on Twilio)
so the **real** adapter code is driven against a **local fake that speaks the
vendor's HTTP contract** — no credentials, no internet, runs on every
`pnpm --filter @abuja/api test:unit`.

- **Suite**: [`test/unit/provider-sandbox.test.ts`](file:///home/Sarugami/Documents/ProjectX/apps/api/test/unit/provider-sandbox.test.ts)
  — **15 tests**, all green. Unit total moved **105 → 120**.
- **Coverage**: payments (init success/reject, verify success/failed/pending,
  refund success/reject, timeout, outage, webhook signature valid/missing/
  tampered/replayed-over-changed-body); notifications (send, WhatsApp
  normalisation, error surfaced); maps (geocode success/non-200→null, route
  success/fallback); storage (private round-trip, malware rejection, oversize
  rejection, missing-object denial).
- **Timeout hardening**: every live HTTP call now carries a 15 s
  `AbortSignal.timeout`, so a hung vendor fails fast instead of pinning a request
  handler or worker slot.
- **Guide**: [provider-integration-guide.md](../operations/provider-integration-guide.md)
  documents, per provider, credentials, sandbox setup, failure/retry behaviour,
  provider limits, cost model (to confirm with finance), and the manual fallback.

**Live validation still pending (operator-run, needs real keys/bucket):** a real
Paystack test charge + webhook, a real Twilio send, a real S3 upload/presigned
URL, and a live geocoder key. These are enumerated in the guide's *Operator
validation required* / *Credential & fallback summary* sections and cannot be
automated without live accounts.
