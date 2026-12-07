# Stitch → Next.js 15 Integration — Phase 1 Repository Inspection

**Status:** Phase 1 (Audit & Mapping) — complete, pending owner decision on the missing Stitch handoff document.
**Branch:** `main` · **HEAD:** `884a0f1cc6d49a8ca630185f01556b05eec625c9`
**Working tree:** `M docs/operations/abuja-platform-official-guidebook.md` (uncommitted).
**Inspection date:** 2026-12-08.

> No production code was changed to produce this report. Per the brief, no new
> components are to be generated until this inspection is signed off.

---

## 0. Blocking finding — the Stitch handoff document is absent

The brief instructs: *"The Stitch handoff document is:
`platform_architecture_next.js_15_integration_plan.md`. Treat that file as the
approved visual and frontend-architecture direction."*

**This file does not exist** anywhere in the repository, the workspace, or the
attachments directory (searched: `**/platform_architecture_next*`,
`**/*integration_plan*`). The nearest existing audit documents are
`docs/audit/ux-audit.md` and `docs/audit/gap-report.md`, which are pre-Stitch.

**Consequence.** The only Stitch specification available is the summary
embedded inside the execution brief itself:
- 12 semantic colour tokens (below),
- a typography direction (Archivo, Recursive, Source Code Pro),
- 4 shared component names (`MobilisationStepper`, `PersistentOrderSummary`,
  `RoleCommandShell`, `ResponsiveLedgerTable`),
- the screen-family list.

The brief's own detail — exact per-screen layouts, the generated sample HTML,
and the pre-resolved placeholder table — is **not** available. Everything else
in this report therefore resolves placeholders against the repository, not
against the Stitch file.

**Decision required from the owner** (see §8): supply the handoff document, or
explicitly authorise implementation from the embedded summary only.

---

## 1. Existing route map (22 routes)

Next.js App Router. No route groups, no `(marketing)`/`(app)` segments, no
`middleware.ts` — route protection is done **client-side per page** (token in
`localStorage`, redirect on 401).

| Family | Route | File |
| --- | --- | --- |
| Public | `/` | `apps/web/src/app/page.tsx` |
| Auth | `/login` | `apps/web/src/app/login/page.tsx` |
| Auth | `/signup` | `apps/web/src/app/signup/page.tsx` |
| Public | `/directory` | `apps/web/src/app/directory/page.tsx` |
| Public | `/operators/[id]` | `apps/web/src/app/operators/[id]/page.tsx` |
| Customer | `/book` | `apps/web/src/app/book/page.tsx` |
| Customer | `/dashboard` | `apps/web/src/app/dashboard/page.tsx` |
| Customer | `/confirm/[token]` | `apps/web/src/app/confirm/[token]/page.tsx` |
| Customer | `/checkin` | `apps/web/src/app/checkin/page.tsx` |
| Supply | `/partners` | `apps/web/src/app/partners/page.tsx` |
| PDI | `/pdi` | `apps/web/src/app/pdi/page.tsx` |
| PDI | `/pdi/[id]` | `apps/web/src/app/pdi/[id]/page.tsx` |
| PDI | `/technician` | `apps/web/src/app/technician/page.tsx` |
| Ops | `/ops` | `apps/web/src/app/ops/page.tsx` |
| Ops | `/ops/compliance` | `apps/web/src/app/ops/compliance/page.tsx` |
| Ops | `/ops/config` | `apps/web/src/app/ops/config/page.tsx` |
| Ops | `/ops/finance` | `apps/web/src/app/ops/finance/page.tsx` |
| Ops | `/ops/flags` | `apps/web/src/app/ops/flags/page.tsx` |
| Ops | `/ops/jobs` | `apps/web/src/app/ops/jobs/page.tsx` |
| Ops | `/ops/observability` | `apps/web/src/app/ops/observability/page.tsx` |
| Ops | `/ops/pilot` | `apps/web/src/app/ops/pilot/page.tsx` |
| Ops | `/ops/technicians` | `apps/web/src/app/ops/technicians/page.tsx` |

**Not present** (Stitch screens that have no existing route): dedicated
machine-owner dashboard, lowbed dashboard, operations "directory" and
"dispute/refund" screens, `404`/`500` pages (`not-found.tsx` / `error.tsx` do
not exist). Per the brief these must **not** become fake routes.

---

## 2. Existing shell / layout map

- `apps/web/src/app/layout.tsx` — bare `RootLayout`; renders `<body>{children}</body>` only. No header, nav, sidebar, footer, or provider.
- **There is no shared authenticated shell and no `RoleCommandShell` equivalent.** Every page renders its own inline header/brand.
- Layout idioms are CSS classes in `globals.css`:
  - `.shell` (max-width 640px) and `.shell.wide` (960px) — form/partners pages.
  - `.site` (1080px) + `.nav` — the public landing page only.
  - `.builder` grid (content + 300px sticky `.builder-aside`) — the order builder.
- The nine `/ops/*` pages have **no shared chrome at all**; each is a standalone page.
- Mobile: no drawer, no bottom navigation, no hamburger. Responsive behaviour is limited to CSS media queries at 880px / 620px / 560px.

**Gap vs. Stitch:** `RoleCommandShell` (dark nav, yellow active indicator,
permission-filtered nav, responsive drawer, account/notifications) does not
exist and must be introduced without changing RBAC.

---

## 3. Existing design-system map

**No Tailwind. No token pipeline. No icon set. No font package.**
Styling is a single hand-authored `apps/web/src/app/globals.css` with CSS custom
properties on `:root` and global element/utility classes.

Current tokens (`:root`) — a **dark** theme:

| Variable | Value | Note |
| --- | --- | --- |
| `--bg` | `#0b1220` | page background (dark navy) |
| `--panel` | `#131c2e` | card surface |
| `--panel-2` | `#1b2740` | raised input surface |
| `--text` | `#e6ecf7` | body text (near-white) |
| `--muted` | `#93a2bd` | secondary text |
| `--accent` | `#f5a623` | amber (≈ Stitch brand yellow family) |
| `--accent-ink` | `#1a1206` | text on accent |
| `--border` | `#26324d` | borders |
| `--ok` | `#2fbf71` | success |

Class inventory (reusable but *global*, not componentised): `.card`, `.item`,
`.pill`, `.chip`, `.status` (+`.VERIFIED/.PUBLISHED/.PENDING/.REJECTED/…`),
`.badge-verified`, `.row`, `.summary-line`, `.summary-total`, `.stepper` /
`.step-chip` (`.active/.done`), `.tabs`/`.tab`, `.photo-grid`, `.avatar`,
`.compare-table`, `.timeline-item`, `.disclaimer-*`, `.btn` (`.ghost/.sm`),
`.eyebrow`, `.hint`, `.error`, `.devcode`, `.muted`.

Fonts: `system-ui, -apple-system, "Segoe UI", Roboto, sans-serif` (no web fonts loaded).

**Gap vs. Stitch:** none of the Stitch semantic token names
(`bg-primary`, `text-on-primary`, `bg-surface`, `border-outline`, …) exist —
confirmed by search (0 matches). The whole surface palette inverts (dark → warm
light). This is the single largest reconciliation.

---

## 4. Existing component reuse map

Only two shared React components exist:

- `apps/web/src/components/OperatorCard.tsx`
- `apps/web/src/components/PlatformDisclaimer.tsx` (used on signup, book, partners, directory, pdi, dashboard, home per prior work)

Plus libraries: `apps/web/src/lib/api.ts` (the API client + all view types) and
`apps/web/src/lib/offline.ts`.

There is **no** shared Button, Input, Select, Modal, Drawer, Alert, Badge,
Stepper, Form-wrapper, or Upload component — all such UI is written inline in
each page against global CSS classes.

**Gap vs. Stitch:** the 4 named components do not exist. Partial/legacy
precursors to reconcile (do not duplicate):
- `.stepper` / `.step-chip` inline markup in the order builder → seed for `MobilisationStepper`.
- `.builder-aside` sticky panel + `.summary-line`/`.summary-total` → seed for `PersistentOrderSummary`.
- `.compare-table` + `.compare-table-wrap` (in `operators/[id]`) → seed for `ResponsiveLedgerTable` (desktop only today; no mobile card fallback).

---

## 5. Existing data / API map per Stitch screen family

All frontend data flows through the single typed client `apps/web/src/lib/api.ts`
(tokens in `localStorage`: `abuja.accessToken` / `abuja.refreshToken`;
`NEXT_PUBLIC_API_URL`, default `http://localhost:4000`). No server actions, no
React Query/SWR — plain `useState`/`useEffect` + manual `refresh()`.

| Stitch screen family | Existing route(s) | API surface (client methods) |
| --- | --- | --- |
| Public / auth | `/`, `/login`, `/signup` | `requestOtp`, `verifyOtp`, `me`, `refresh` |
| Customer dashboard | `/dashboard` | `myBookings`, `booking(id)` |
| Order builder (5 steps) | `/book` | `catalogue*`, `machines`, `directory*`, `operators`, `quotes.*` (`createQuote`, `quote`, `updateQuoteConfig`, `quotePricing`, `quoteHold`), `lowbeds` |
| Quote & payment | `/book`, `/confirm/[token]` | `quotePricing`, `createPaymentIntent`, `paymentIntents` |
| Booking detail/history | `/dashboard` | `myBookings`, `booking`, `bookingOperations`, `bookingPayouts` |
| Machine owner | `/partners` (owner tab) | `onboardingOverview`, `createSupplier`, `addSupplierDocument`, `createMachine`, `uploadAsset`, `setMachineAvailability`, `publishMachine` |
| Operator | `/partners` (operator tab), `/operators/[id]` | `createOperator`, `updateOperatorProfile`, `addOperatorCredential`, `addWorkExperience`, `publishOperator`, `operator(id)` |
| Lowbed | `/partners` (lowbed tab) | `createLowbed`, `listLowbeds` |
| PDI technician | `/technician`, `/pdi`, `/pdi/[id]` | `createTechnician`, `addTechnicianCredential`, `submitTechnicianProfile`, `myPdiOrders`, `pdiOrder`, `pdiChecklist*`, `uploadAsset`, `submitPdiEvidence`, `submitPdiResult` |
| Operations/admin | `/ops/*` | `adminOverview`, `adminExceptions`, `bookingOperations`, `bookingPayouts`, `payout*`, `compliance*`, `flags*`, `jobs*`, `observability*`, `pilot*` |

**Gap vs. Stitch:** several Stitch screens (owner dashboard, lowbed dashboard,
ops directory/disputes) have API support but no dedicated route/UI yet — they
would be **new presentation over existing endpoints**, which is in scope;
inventing new endpoints is not.

---

## 6. Exact enum / DTO names found

### 6.1 Quote calculation fields (brief §6.1)

Actual server-calculated quote DTO (`QuoteView` in `lib/api.ts`): `lines[]`
(`{code,label,quantity,amountMinor}`), `rentalDays`, `subtotalMinor`,
`customerFeeMinor`, `customerTotalMinor`, `depositMinor`.

Actual line-item `code` values emitted by the pricing engine
(`apps/api/src/modules/pricing/engine.ts`):

| Stitch concept | Repository reality | Verdict |
| --- | --- | --- |
| Machine amount | `MACHINE_RENTAL` (+ `ATTACHMENTS`) | ✅ exists |
| Operator amount | `OPERATOR_FEE`, `OPERATOR_SERVICE_FEE` | ✅ exists |
| PDI amount | `PDI` | ✅ exists |
| Delivery / lowbed | `LOWBED_MOBILISATION` | ✅ exists |
| Fuel | `FUEL` (wet lease) | ✅ exists |
| Platform fee | `CUSTOMER_CONVENIENCE_FEE` → `customerFeeMinor` | ✅ exists (customer-side). `PLATFORM_FEE`/`SUPPLIER_COMMISSION` are **ledger/take-side**, not shown to customers |
| Total | `customerTotalMinor` (+ `subtotalMinor`, `depositMinor`) | ✅ exists |
| Currency | `BookingView.currencyCode` only; quote lines carry **no** currency field | ⚠️ partial |
| Payment status | separate `PaymentStatus` enum on the payment intent — **not** part of the quote | ⚠️ lives elsewhere |
| **Taxes** | `LedgerEntryType.TAX` exists in the ledger but is **not** a quote line | ❌ not exposed in quote |
| **Discounts** | no discount field anywhere in the quote DTO or engine | ❌ does not exist |

**Do not invent `taxes` or `discounts` in the frontend.** Render only lines the
server returns.

### 6.2 Enum / status values (brief §6.2) — from `schema.prisma` + `@abuja/shared/states.ts`

- **Booking** (`BookingStatus`, 20 values): `DRAFT, QUOTED, PENDING_CONFIRMATION, AWAITING_PAYMENT, PAID, PDI_PENDING, DISPATCH_READY, IN_TRANSIT, DELIVERED, ACTIVE, COMPLETION_PENDING, COMPLETED, EXPIRED, DECLINED, CANCELLED, PDI_FAILED, SWAP_REQUIRED, BREAKDOWN, DISPUTED, REFUNDED`. Canonical transitions in `packages/shared/src/states.ts`.
- **Quote** (`QuoteStatus`): `DRAFT, QUOTED, HOLD_CREATED, CONVERTED, EXPIRED, ABANDONED`.
- **Payment** (`PaymentStatus`): `INITIATED, REQUIRES_ACTION, AUTHORISED, CAPTURED, HELD, PARTIALLY_RELEASED, RELEASED, FAILED, CANCEL_PENDING, REFUND_PENDING, REFUNDED, RECONCILIATION_REQUIRED`.
- **Verification** (`VerificationStatus`): `DRAFT, PENDING_VERIFICATION, VERIFIED, REJECTED, SUSPENDED`.
- **Document review** (`DocumentReviewStatus`): `PENDING, APPROVED, REJECTED, EXPIRED`.
- **PDI** (`PdiStatus`): `NOT_REQUIRED, SCHEDULED, IN_PROGRESS, PASSED, FAILED, WAIVED`.
- **Assignment / participant** (`ParticipantType` = `SUPPLIER, OPERATOR, LOWBED, TECHNICIAN`; `ParticipantStatus` = `PENDING, NOTIFIED, CONFIRMED, DECLINED, TIMEOUT, CANCELLED`).
- **Dispatch** (`DispatchMilestone`, 12 values): `BOOKING_CONFIRMED, PDI_SCHEDULED, PDI_PASSED, YARD_RELEASE, LOWBED_ASSIGNED, LOADING_STARTED, MACHINE_DEPARTED, MACHINE_ARRIVED, MACHINE_UNLOADED, OPERATOR_ARRIVED, HANDOVER_ACCEPTED, RENTAL_ACTIVE`; `MilestoneStatus` = `PENDING, IN_PROGRESS, COMPLETED, SKIPPED, FAILED`.
- **Payout** (`PayoutStatus`): `PENDING, APPROVED, PAID, FAILED, CANCELLED`; `PayoutPayeeType` = `SUPPLIER, OPERATOR, LOWBED, TECHNICIAN, PLATFORM`.
- **Machine listing** (`MachineListingStatus`): `DRAFT, PENDING_VERIFICATION, PUBLISHED, SUSPENDED, RETIRED`.
- **Roles** (`RoleCode`): `SUPER_ADMIN, OPERATIONS_AGENT, FINANCE_ADMIN, COMPLIANCE_ADMIN, COMPANY_ADMIN, CUSTOMER, MACHINE_OWNER, OPERATOR, LOWBED_PROVIDER, PDI_TECHNICIAN`.
- Also relevant: `HoldStatus`, `RefundStatus`, `DisputeStatus`, `IncidentStatus`, `InvoiceStatus`, `JobStatus`, `AssetKind`, `OperatorSource`, `OperatorLockRule`, `DistanceSource`, `FuelMode`, `DailyStatus`, `SyncState`.

**Action (brief §6.2):** create **one** presentation mapping layer
(raw enum → label/description/tone) — read-only, no change to enum values.

### 6.3 Upload / signed-URL rules (brief §6.3) — from `apps/api/src/env.ts` + `lib/objectstore/validate.ts`

- Max size: `MAX_UPLOAD_BYTES` default `8388608` (8 MB).
- MIME allow-list: `image/jpeg, image/png, image/webp, image/heic, image/heif, application/pdf, video/mp4, video/quicktime`; overridable via `STORAGE_ALLOWED_MIME` (comma-separated).
- Kind constraint: `PHOTO→image/*`, `VIDEO→video/*`, `DOCUMENT→application/pdf`.
- Signature validation: magic-byte sniff, must agree with the declared MIME (heic↔heif tolerated).
- Malware scan: `STORAGE_SCANNER` = `signature` (default) or `none` (warns in deployed envs).
- Signed URL TTL: `STORAGE_SIGNED_URL_TTL_SECONDS` default `900`.
- Upload is a single `POST /v1/assets`; **no client retry loop** exists. Deletion via the asset delete endpoint.
- Storage driver: `OBJECT_STORAGE_DRIVER` = `local` (default, HMAC signed token) | `s3` (`S3_BUCKET`, `S3_REGION` default `auto`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE`).

**Action:** the upload component must read these from the existing validation
source of truth. Do **not** hard-code a second, conflicting limit from any
Stitch mock.

### 6.4 Operator & technician credential fields (brief §6.4) — from `onboarding/schemas.ts`

- **Operator credential:** `{ credentialType, number?, issuedBy?, issuedAt?, expiresAt?, assetId? }`.
- **Operator professional profile:** `{ headline?, summary?, photoAssetId?, languages?, yearsExperience?, availabilityStatus? }` (`availabilityStatus` ∈ `AVAILABLE, BUSY, UNAVAILABLE`).
- **Technician credential:** same shape as operator credential.
- **Service areas / classes / availability:** real fields exist via `ServiceAreaType`, `MachineListingStatus`, `OperatorAvailability`, `AvailabilitySource`.
- **Verification:** `VerificationStatus`. **PDI payout status:** `PayoutStatus` (via `PayoutPayeeType.TECHNICIAN`).

Only render sections backed by real data; otherwise show an explicit empty /
"not yet provided" state.

---

## 7. Conflicts between the Stitch direction and the repository

| # | Conflict | Nature | Safe resolution |
| --- | --- | --- | --- |
| C1 | Repo theme is **dark**; Stitch is **light/warm construction** | Fundamental palette inversion | Introduce Stitch tokens as the *canonical* semantic layer mapped onto the existing CSS-variable mechanism (`:root`), then restyle surfaces. No Tailwind introduction required — keeps deps unchanged. |
| C2 | Stitch uses Tailwind-style class names (`bg-primary`, `bg-surface`, `border-outline`) | 0 occurrences in repo | Map Stitch token names → CSS variables + utility classes; do **not** add Tailwind unless the owner wants a build-system change. |
| C3 | No shared shell; ops pages have no nav | Missing structure | Build `RoleCommandShell` as a new shared component; adopt it progressively. Must filter nav by existing permissions — no RBAC change. |
| C4 | 4 named Stitch components absent; legacy partial equivalents exist | Duplication risk | Extend the existing `.stepper`/`.builder-aside`/`.compare-table` markup rather than creating parallel systems. |
| C5 | Hard-coded hex colours in pages conflict with a token system | e.g. `SEVERITY_COLOR` in `ops/page.tsx` (`#c0392b/#b9770e/#2471a3`), `.error #ff7a7a`, `.todo #ffb454` | Replace with semantic tokens (`status-danger/warning/info`). |
| C6 | `.status.*` classes distinguish state by **colour only** | Accessibility defect | Add text/icon to every status badge (brief §8). |
| C7 | Fonts: Stitch wants Archivo / Recursive / Source Code Pro | No fonts loaded today | Decide whether to add `next/font` web fonts (new dependency/weight) or reproduce hierarchy with system fonts. Brief permits retaining current font if the swap is risky. |
| C8 | Stitch shows taxes/discounts in the price block | Not in the quote DTO | Render only server lines; report as a genuine data gap (§5, §6.1). |
| C9 | Stitch implies new dashboards/routes (owner, lowbed, ops directory) | No existing route | Build as new presentation over existing APIs, or defer. Must not create fake routes. |
| C10 | No `404`/`500` pages | Missing | Add `not-found.tsx` / `error.tsx` in Stitch styling. |
| C11 | The Stitch handoff document itself is missing | **Blocker for fidelity** | Owner to supply it, or authorise spec-from-brief. |

---

## 8. Items requiring a safe compatibility decision (owner input)

1. **Handoff document** — supply `platform_architecture_next.js_15_integration_plan.md`, or authorise implementation from the brief's embedded summary. *(Blocking.)*
2. **Theme switch** — confirm the full app moves from the current dark theme to the Stitch warm-light construction theme (C1). This is a large, visible change across all 22 routes.
3. **Tailwind or CSS variables** — confirm "CSS variables only" (no new build dependency) vs. introducing Tailwind (C2/C7).
4. **Fonts** — add Archivo/Recursive/Source Code Pro via `next/font`, or keep system fonts (C7).
5. **Scope of new routes** — build owner/lowbed/ops-directory dashboards now, or defer and restyle existing routes only (C9).

---

## 9. What this inspection did NOT touch

- No backend, API contract, DTO, enum, RBAC, migration, or test changed.
- No components created (per the brief's sequencing rule).
- `pnpm verify` was **not** re-run — the tree has only a doc edit, no code change. The last green baseline (161 unit / 85 e2e / build / bundle guard) stands.

---

*Next: Phase 2 (shared design foundation) only after §8 decisions are made.*
