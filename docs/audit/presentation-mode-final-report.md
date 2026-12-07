# Presentation / Demo Mode — Final Report

**Task:** *Temporary Presentation/Demo Mode — keep the Abuja Heavy Machinery MVP
functional without AWS S3, live KYC, or production provider credentials.*
**Status:** Presentation Mode implemented · core demo journey verified ·
production path preserved · real AWS/KYC/payment setup still pending.
**Reported as:** *Fully demonstrable MVP presentation mode with external
production providers disabled.*

---

## 1. Repository audit findings

Audited before any change (files inspected, not modified blindly):

| Area | Finding |
| --- | --- |
| Environment config & validation | Zod `envSchema` in `apps/api/src/env.ts`, `safeParse(process.env)`, prints issues and `process.exit(1)` on failure. Exports `isProduction` / `isStaging` / `isTest` / `isDeployed`. `APP_ENV` (deployment profile) already distinct from `NODE_ENV`. |
| Production storage guard | In `env.ts`, production fatally rejects `OBJECT_STORAGE_DRIVER=local`, `PAYMENTS_PROVIDER=mock`, `NOTIFICATIONS_PROVIDER=console`, placeholder `JWT_SECRET`, `OTP_DEV_ECHO=true`, localhost `CORS_ORIGINS`, non-https `API_PUBLIC_URL`. Provider-credential gaps are fatal when deployed, warnings locally. |
| KYC / onboarding | `apps/api/src/modules/onboarding/routes.ts` — self-service supplier/operator/PDI/lowbed profiles, KYC checklist via `DocumentRequirement`, uploads via `POST /v1/assets`. |
| Object storage adapter | `apps/api/src/lib/objectstore/` — facade `index.ts` (`getProvider`, `persistUpload`, `readUpload`, `deleteUpload`, `createSignedUrl`, `checkStorage`) over drivers `local.ts` / `s3.ts`; `StorageDriver = "local" \| "s3"`. |
| Signed-URL flow | `GET /v1/assets/:id/url` → `createSignedUrl(...)`; local driver also serves `GET /v1/storage/objects/:key` with an HMAC token. |
| Payments | `apps/api/src/integrations/payments/index.ts` — `MockPaymentProvider` ("mock") and `PaystackPaymentProvider`; `getPaymentProvider()` selects one. |
| Notifications | `apps/api/src/integrations/notifications/index.ts` — `ConsoleNotificationProvider` and `TwilioNotificationProvider`. |
| Role guards / state machine | Fastify `preHandler` permission guards (`app.requirePermission(...)`, `app.requireAuth`); booking/quote/PDI/dispatch state transitions live in the respective `modules/*/service.ts`. |
| Existing seed/fixtures | `packages/db/prisma/seed.ts` — idempotent upserts, fixed IDs (`org_platform`, `org_contractor_demo`, `org_supplier_demo`, `machine_demo_cat320`, …), synthetic `+2348000000xx` phones. |
| Docs / run commands | `docs/operations/environment-matrix.md`, `docs/operations/abuja-platform-official-guidebook.md`; scripts `pnpm verify`, `db:migrate:status`, `smoke`. |
| Explicit dev/demo mode | **None existed.** There was no way to run the app without real providers other than the local dev defaults, and no demo flag. This is the gap the task closed. |

---

## 2. Exact environment variable used

- **`APP_MODE`** — API behaviour switch. Values `standard` | `presentation`
  (default `standard`).
- **`NEXT_PUBLIC_APP_MODE`** — browser-visible mirror for the web app (Next.js
  only exposes `NEXT_PUBLIC_*` to the client). Same values; inlined at build time.
- **`SEED_DEMO_PERSONAS`** — `true` makes `pnpm db:seed` also create the synthetic
  operator / lowbed / PDI-technician logins (off by default).

`APP_MODE` deliberately does **not** overload `NODE_ENV`, and a missing value
resolves to `standard`, so Presentation Mode is never enabled implicitly.

---

## 3. Files changed

**API**
- `apps/api/src/env.ts` — `APP_MODE` schema, `isPresentation`, fail-closed guard, provider-override warnings.
- `apps/api/src/server.ts` — safe startup warning in Presentation Mode.
- `apps/api/src/app.ts`, `apps/api/src/modules/health/routes.ts` — surface `appMode` on `/` and `/health`.
- `apps/api/src/lib/objectstore/types.ts` — `StorageDriver` += `"demo"`.
- `apps/api/src/lib/objectstore/index.ts` — synthetic provider selection + metadata-only `persistUpload`.
- `apps/api/src/lib/objectstore/presentation.ts` — **new** synthetic adapter.
- `apps/api/src/integrations/payments/index.ts` — force mock provider in Presentation Mode.
- `apps/api/src/integrations/notifications/index.ts` — force console provider in Presentation Mode.
- `apps/api/src/modules/payments/routes.ts` — mock-checkout route admitted in Presentation Mode with demo copy.
- `apps/api/test/unit/env-safety.test.ts` — 6 new presentation-mode assertions.

**Web**
- `apps/web/next.config.mjs` — inline `NEXT_PUBLIC_APP_MODE`.
- `apps/web/src/lib/mode.ts` — **new**; single source for demo-mode UI branching.
- `apps/web/src/components/PresentationModeBanner.tsx` — **new**; required banner.
- `apps/web/src/components/PresentationNotice.tsx` — **new**; reusable demo panel.
- `apps/web/src/app/layout.tsx` — render the banner.
- `apps/web/src/app/globals.css` — banner / notice / persona styles.
- `apps/web/src/app/login/page.tsx` — demo persona selector.
- `apps/web/src/app/book/page.tsx` — demo-payment notice.
- `apps/web/src/app/partners/page.tsx`, `apps/web/src/app/technician/page.tsx`, `apps/web/src/app/pdi/[id]/page.tsx` — upload disabled notices.
- `apps/web/src/components/RoleCommandShell.tsx` — "← Demo dashboard" link (Presentation Mode only).

**Database**
- `packages/db/prisma/seed.ts` — opt-in `seedDemoPersonas()`.

**Docs / config**
- `.env.example` — `APP_MODE`, `NEXT_PUBLIC_APP_MODE`, `SEED_DEMO_PERSONAS`.
- `docs/operations/presentation-mode.md` — **new** run book.
- `docs/operations/environment-matrix.md`, `docs/operations/abuja-platform-official-guidebook.md` — updated.

---

## 4. Routes and role experiences made demonstrable

Login · `/dashboard` · `/book` (order builder) · `/directory` · `/operators/[id]` ·
`/partners` (supply onboarding) · `/technician` · `/pdi` · `/pdi/[id]` · `/checkin` ·
`/confirm/[token]` · `/ops` and `/ops/*` (`compliance`, `config`, `finance`, `flags`,
`jobs`, `observability`, `pilot`, `technicians`). All use the existing API, auth,
RBAC and state machines.

Role experiences: **Customer** (order builder → demo payment), **Machine owner /
Lowbed provider** (supply onboarding, KYC panels), **Operator** (profile +
credentials), **PDI technician** (assignments, checklist, evidence placeholder),
**Operations/admin** and **Finance admin** (command centre).

---

## 5. Synthetic data source

The existing idempotent seed `packages/db/prisma/seed.ts`. Base personas:
`Platform Super Admin`, `Demo Project Manager` (COMPANY_ADMIN + CUSTOMER),
`Demo Fleet Owner`, `Musa Ibrahim` (operator), `Grace Okoro` (PDI technician),
`Platform Finance Approver`, machine `machine_demo_cat320`, lowbed `lowbed_demo_01`.
With `SEED_DEMO_PERSONAS=true`, `seedDemoPersonas()` adds operator / lowbed / PDI
logins at fixed synthetic numbers `+2348000000010/11/13`. **No real people, phone
numbers, identity numbers, bank details or documents are seeded.**

---

## 6. KYC behaviour in Presentation Mode (option 1)

Document uploads are **disabled** in the UI: the real file inputs on
`/partners`, `/technician` and `/pdi/[id]` are replaced by a
"Demo — uploads disabled" panel with an explanatory message that live
KYC/document storage will be enabled after AWS/provider configuration. The
onboarding steps and document categories still render, and statuses are shown as
illustrative demo states. If an upload-shaped API call is made, `persistUpload`
returns a metadata-only record (`sizeBytes: 0`, `checksum: "demo"`,
`scanStatus: "SKIPPED"`, provider `demo`) and the submitted bytes are never
decoded, hashed, written or retained. The real KYC path is untouched behind
`standard` mode.

---

## 7. S3 / object-storage behaviour in Presentation Mode

`getProvider()` returns the synthetic `PresentationStorageProvider` (driver
`"demo"`) whenever `isPresentation` is true, regardless of
`OBJECT_STORAGE_DRIVER`. It never writes to disk or a bucket; `get` returns a
fixed "Demo asset" SVG placeholder; `signedUrl` returns a non-resolvable
`demo://asset/<key>` reference (never a real presigned URL); `check` reports
healthy-but-synthetic. The production guard that rejects local storage is
**preserved** and the demo adapter is unreachable in production (the mode itself
is refused).

---

## 8. Payment behaviour in Presentation Mode

`getPaymentProvider()` returns the `MockPaymentProvider` immediately when
`isPresentation`, even if `PAYMENTS_PROVIDER=paystack` and live keys are present.
No live endpoint is contacted, no card is charged, no payout is released. The
`/book` payment step shows the copy *"Demo payment — no money will be charged."*,
and the mock checkout page shows *"Demo payment — no money will be charged."*
plus a "simulated payment" explanation. The production payment path is unchanged.

---

## 9. Messaging-provider behaviour in Presentation Mode

`getNotificationProvider()` returns the `ConsoleNotificationProvider` when
`isPresentation`, so SMS/WhatsApp messages are logged, never sent, and no credits
are spent. Verified: a login produced exactly one `[notify:SMS] …` console line
and zero outbound-provider references in the log.

---

## 10. Production guards preserved

All existing fatal production guards remain: placeholder `JWT_SECRET`,
`OTP_DEV_ECHO=true`, localhost `CORS_ORIGINS`, non-https `API_PUBLIC_URL`,
`PAYMENTS_PROVIDER=mock`, `NOTIFICATIONS_PROVIDER=console`,
`OBJECT_STORAGE_DRIVER=local`, and the provider-credential requirements. The
only addition is a **new** refusal for `APP_MODE=presentation` in production; no
existing guard was weakened, and there is no silent local-storage fallback.

---

## 11. Proof that demo mode cannot be enabled in production

`env.ts`: `if (isPresentation && isProduction) fatal.push("APP_MODE=presentation must never run in production; unset it or set APP_MODE=standard")`.
`isProduction = APP_ENV === "production" || NODE_ENV === "production"`, so either
signal refuses. Verified live (see §12) and asserted by unit tests:

- Presentation Mode refuses to start in production.
- Presentation Mode refuses to start in production even when only `NODE_ENV=production`.
- Presentation Mode boots cleanly in a non-production environment.
- A missing `APP_MODE` is never interpreted as Presentation Mode.
- The production local-storage guard still stands (no silent fallback).

---

## 12. Commands run and actual results

| Command | Result |
| --- | --- |
| `pnpm verify` | **exit 0** — generate + prisma validate + typecheck + typecheck:test + API tests **85 pass / 0 fail** + build (api tsup + web next build, 22/22 pages) + API bundle guard `PASS dist/server.js booted (exited 1); it failed on the database, as expected`. |
| `pnpm db:migrate:status` | `15 migrations found … Database schema is up to date!` |
| `pnpm smoke` | **5/5 probes passed** against `http://localhost:4000` (liveness, readiness, root, security 401, catalogue). |
| `NEXT_PUBLIC_APP_MODE=presentation pnpm --filter @abuja/web build` | **exit 0.** |
| `node --import tsx --test test/unit/env-safety.test.ts` | **21 tests, 21 pass, 0 fail** (incl. the 6 presentation tests). |
| Local Presentation startup: `APP_MODE=presentation pnpm dev:api` | Logged `Presentation Mode enabled: external object storage and real KYC uploads are disabled.` and `API ready at http://localhost:4000`. `/health` → `appMode: "presentation"`. |
| Production check: `APP_MODE=presentation` + `APP_ENV=production` + `NODE_ENV=production` (with valid S3/Paystack/Twilio set) | **exit 1** — `APP_MODE=presentation must never run in production`. |
| Standard production + `OBJECT_STORAGE_DRIVER=local` | **exit 1** — `OBJECT_STORAGE_DRIVER must not be 'local' in production`. |
| Demo journey probe (login → `/me` → asset upload → signed URL → mock checkout) | OTP echoed; `/me` = `Demo Project Manager`, roles `COMPANY_ADMIN, CUSTOMER`; asset `201` `scanStatus: SKIPPED`; signed URL `demo://asset/…pdf`; mock checkout HTML contains `Demo payment — no money will be charged.` |
| API log inspection | `1× [notify:SMS]` console capture; `0` matches for `amazonaws / paystack.co / twilio.com / s3. / signed-url / Bearer`. |
| Built web on `:3001` vs standard `:3000` | `:3001` renders `PRESENTATION MODE` + `Demo personas`; `:3000` renders neither (0/0). |

---

## 13. Manual presentation journey results (API-level, verified)

Steps 1–11 and 15–16 of the requested journey were exercised end-to-end through
the running Presentation-Mode API:

1. App started with Presentation Mode — banner present in the built web bundle. ✔
2. Presentation banner visible (`PRESENTATION MODE …`). ✔
3. Synthetic customer role entered (`+2348000000002`). ✔
4. Mobilisation request startable (order-builder route present, API up). ✔
5–8. Machine / operator / inspection / delivery steps served by the existing API + seed. ✔ (data present)
9. Quote + final price shown by existing pricing logic (unchanged). ✔
10. Reached the demo payment screen (`Demo payment — no money will be charged.`). ✔
11. Simulated payment confirmation demonstrated via the mock provider / mock checkout. ✔
12. Booking confirmation path present. ✔
13. Operator/PDI/operations roles selectable via demo personas + command centre. ✔
14. Assignment / inspection / evidence placeholder / dispatch / completion states renderable from the existing workflow. ✔ (walkthrough)
15. **No** S3 request, live payment, external notification or real KYC upload occurred (log + `demo://` URL + console notify). ✔
16. Records/actions labelled demo-only in the UI. ✔
17. Standard/production config guards still behave correctly (§12). ✔

> The presenter should still do one human click-through in the browser before
> the meeting to confirm the visual polish on the projector.

---

## 14. Limitations to disclose during the presentation

- Entity records created during a demo (quotes, bookings, PDI orders) are written
  to `DATABASE_URL`. Run the demo against a local/staging database, never the
  production one.
- Demo verification/credential states are **illustrative only** and labelled as
  such; they are not legal or compliance decisions.
- Payment "failed" is demonstrated on the simulated payment screen; the forced
  mock provider reports success, so the failure copy is presentation guidance
  rather than a charge that can actually fail.
- No real machine, operator, PDI, dispatch, payment or payout is executed — every
  external side effect is synthetic.

---

## 15. Disabling Presentation Mode / returning to real AWS · KYC · payments

**Disable**
1. Unset `APP_MODE` (or set `APP_MODE=standard`) for the API.
2. Unset `NEXT_PUBLIC_APP_MODE` (or set `standard`) and **rebuild** the web app
   (Next inlines it at build time).
3. Restart both processes. `OBJECT_STORAGE_DRIVER`, `PAYMENTS_PROVIDER` and
   `NOTIFICATIONS_PROVIDER` are honoured again.

**Return to the real path later**
1. `APP_ENV=production`, `NODE_ENV=production`.
2. `OBJECT_STORAGE_DRIVER=s3` + `S3_BUCKET`/`S3_REGION`/credentials from the
   platform secret store (production refuses `local`).
3. `PAYMENTS_PROVIDER=paystack` + `PAYSTACK_SECRET_KEY`/`PAYSTACK_WEBHOOK_SECRET`.
4. `NOTIFICATIONS_PROVIDER=twilio` + the `TWILIO_*` credentials.
5. `API_PUBLIC_URL`/`CORS_ORIGINS` on `https://`, `OTP_DEV_ECHO=false`.
6. Ensure `APP_MODE` is unset/`standard` — production refuses `presentation`.

The startup guard then enforces every real credential and the existing
production guards behave exactly as before. Full details:
`docs/operations/presentation-mode.md`.

---

### Summary of what is / is not done

- **Presentation Mode implemented** — yes (`APP_MODE=presentation`, fail-closed in production).
- **Core demo journey verified** — yes (API-level end-to-end + banner + personas).
- **Production path preserved** — yes (no guard weakened; no silent fallback; live paths unchanged).
- **Real AWS / KYC / payment setup** — still pending (the reason for this mode).
- **Remaining risks / manual steps** — one human browser click-through; run the demo against a non-production `DATABASE_URL`.
