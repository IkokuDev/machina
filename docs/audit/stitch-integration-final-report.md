# Stitch → Next.js 15 Integration — Final Report

**Task:** Translate the approved Stitch visual direction into the existing
Abuja Heavy Machinery & Mobilisation Platform MVP (Next.js 15 frontend).
**Branch:** `main` · **Report date:** 2026-12-08.
**Companion documents:**
[Phase 1 inspection](file:///home/Sarugami/Documents/ProjectX/docs/audit/stitch-integration-inspection.md).

> This prompt was self-contained: no external Stitch handoff file, HTML export,
> or integration-plan document was required. No demo application, mock backend,
> parallel database, new auth, new payment, or new booking state machine was
> introduced. All changes are presentational and confined to `apps/web`.

**How to read this report** — the four required buckets are kept distinct:

| Bucket | Sections |
| --- | --- |
| Visual redesign implemented | 3–10 |
| Existing functionality verified | 2, 11, 12, 15 |
| Remaining backend / data gaps | 14 |
| Human visual review still required | 13, 16 |

---

## 1. Executive summary

The dark navy theme was replaced with a warm, light, construction-focused theme
driven entirely by CSS custom properties in the single hand-authored
[globals.css](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/globals.css)
(no Tailwind, no new styling build system). Four shared components plus a
status-presentation layer were added and applied progressively across the
existing routes. The customer order-builder now visually communicates the
process flow **Machine → Operator → Inspection → Delivery → Final price** via a
5-stage stepper and a server-value-only order summary.

No API route, contract, RBAC rule, Prisma model, pricing calculation, payment
flow, booking/mobilisation state machine, storage rule, KYC rule, PDI rule, or
background job was modified. The full verification gate passes.

---

## 2. Existing functionality verified — what was explicitly preserved

The following were **not changed** (frontend-only work):

- **API routes/contracts** — every data read/write still flows through
  [api.ts](file:///home/Sarugami/Documents/ProjectX/apps/web/src/lib/api.ts);
  no endpoint, payload, or query was altered.
- **Auth & session** — access token stays in `localStorage`
  (`abuja.accessToken`/`abuja.refreshToken`); client-side guard (redirect on
  missing token / 401) is preserved on every page, now also inside
  `RoleCommandShell`.
- **RBAC** — `RoleCommandShell` shows only nav items the current user's roles
  permit; no admin control was added beyond current permissions.
- **Prisma models & migrations** — untouched (15 migrations, schema up to date).
- **Quote/pricing** — the browser renders only server-returned values; no second
  price calculation and no tax/discount line was added (see §7).
- **Payment** — intent/webhook/refund/reconciliation untouched.
- **Booking & mobilisation state machine** — not extended; the stepper maps
  existing state to presentation states only.
- **Private storage & signed URLs** — uploads still go through the single
  `POST /v1/assets`; allowlist/`MAX_UPLOAD_BYTES` untouched (see §9).
- **KYC/document verification, PDI, dispatch, background jobs & notifications** —
  business logic untouched.

---

## 3. Visual redesign implemented — token system

Canonical construction token system authored in `:root`
([globals.css](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/globals.css#L1-L50)):

- Brand: `--color-brand-yellow:#ffcc00`, `-hover:#e6b800`, `-ink:#332900`.
- Surfaces: `--color-surface-base:#f7f4ec`, `-raised:#fffdf8`, `-muted:#ece9e0`,
  `-dark:#20211f`, `-dark-raised:#2b2c29`.
- Border/text: `--color-border:#d8d3c7`, `-strong:#b7b0a3`,
  `--color-text-primary:#1e201d`, `-secondary:#5d615a`, `-muted:#777a73`,
  `-on-dark:#fffdf8`.
- Semantic: `--color-success:#287a4b`, `--color-warning:#a96800`,
  `--color-danger:#b42318`, `--color-info:#1f5f8b` (+ `-soft` variants).
- `--radius-sm/md/lg`, `--shadow-sm/md`, `--focus-ring`.
- Legacy aliases (`--bg`, `--panel`, `--accent`, `--muted`, `--border`, `--ok`)
  are retained so un-migrated markup still resolves to the new palette; nothing
  new is authored against them.

**Yellow-on-light rule enforced:** yellow is never used as text on a light
surface (links use `--color-info`; `.eyebrow` uses `--color-brand-yellow-ink`).
`viewport.themeColor` in
[layout.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/layout.tsx)
changed `#0b1220 → #f7f4ec`.

---

## 4. Visual redesign implemented — shared components delivered

| Component | File | Notes |
| --- | --- | --- |
| `MobilisationStepper` | [MobilisationStepper.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/components/MobilisationStepper.tsx) | 5 stages; states completed/current/upcoming/blocked/missing/error; colour **+ icon + text**; `nav` + `aria-current`, accessibly labelled. No new state machine. |
| `PersistentOrderSummary` | [PersistentOrderSummary.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/components/PersistentOrderSummary.tsx) | Seeded from `.builder-aside`/`.summary-line`/`.summary-total`; desktop sticky, mobile `<details>` collapsible; renders **only server `quote.pricing` values**; no client price math, no fake tax/discount line. |
| `RoleCommandShell` | [RoleCommandShell.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/components/RoleCommandShell.tsx) | Dark `#20211F` sidebar, yellow active-route indicator, warm off-white content; role-aware nav (never shows an inaccessible route); mobile drawer with dialog semantics + Escape + focus management. |
| `ResponsiveLedgerTable` | [ResponsiveLedgerTable.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/components/ResponsiveLedgerTable.tsx) | Desktop table + mobile card fallback at ≤620px; preserves permissions/actions props. |
| `StatusBadge` + `statusLabels` | [StatusBadge.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/components/StatusBadge.tsx), [statusLabels.ts](file:///home/Sarugami/Documents/ProjectX/apps/web/src/lib/statusLabels.ts) | Presentation-only enum→`{label,tone}` map. Status is **never conveyed by colour alone** (dot + text always present). |

Shared styling for all of the above lives in the "Shared design-system
components (Phase 2)" block of `globals.css`.

---

## 5. Visual redesign implemented — customer journey

- [book/page.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/book/page.tsx) —
  stepper replacing the inline `.stepper`; `PersistentOrderSummary` replacing the
  inline aside; status text → `StatusBadge`; wrapped in `RoleCommandShell`.
- [dashboard/page.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/dashboard/page.tsx) —
  `RoleCommandShell`, "Your bookings" card, explicit empty state, account status
  badge, header action.
- [confirm/[token]/page.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/confirm/[token]/page.tsx) —
  booking status badge.
- [checkin/page.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/checkin/page.tsx) —
  check-in status badges; wrapped in `RoleCommandShell`.

The copy on the builder still states the flow explicitly:
"machine → operator → inspection → delivery → final price".

---

## 6. Visual redesign implemented — role & onboarding

- [partners/page.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/partners/page.tsx) —
  `RoleCommandShell`; verification/document/listing badges; alert-styled notices.
- [technician/page.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/technician/page.tsx) —
  shell; KYC read via `onboardingMe().kyc` (the `CurrentUser` DTO has no `.kyc`);
  badges.
- [pdi/page.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/pdi/page.tsx) and
  [pdi/[id]/page.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/pdi/[id]/page.tsx) —
  shell; skeleton loading; empty/forbidden `.state-box`; alert errors; PDI badges.
- [operators/[id]/page.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/operators/[id]/page.tsx) —
  availability badge (page remains the public customer-safe profile).

---

## 7. Visual redesign implemented — operations/admin

All nine `/ops/*` screens moved under a shared
[ops/layout.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/ops/layout.tsx)
wrapping `RoleCommandShell`; per-page `<main>` wrappers removed; hard-coded
severity/scorecard hex colours replaced with semantic tokens; error cards →
`.alert`.

[ops/page.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/ops/page.tsx)
(command centre) additionally upgraded bookings, selected booking, participant
confirmations, dispatch milestones, and payouts to `StatusBadge` while keeping
the Confirm / Complete / Schedule PDI / Release action buttons intact.

---

## 8. Visual redesign implemented — public, auth & global states

- Public/auth screens (`/`, `/login`, `/signup`, `/directory`) were already
  token-driven; only palette aliases changed under them.
- New global states:
  [not-found.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/not-found.tsx) and
  [error.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/error.tsx)
  (the inspection flagged these as missing).
- Reusable `.alert`, `.skeleton`, `.state-box`, `.modal-*`, `.sr-only` primitives
  added to `globals.css`.

---

## 9. Responsive & accessibility pass (Phase 6)

**Breakpoints reviewed:** 320 / 375 / 390 / 768 / 1024 / 1280 px.

- Shell collapses to a single column at ≤880px (sidebar → mobile top bar +
  drawer); content padding tightens; `≤480px` block further reduces padding,
  stacks the content header, and shrinks chip/badge sizes.
- Builder collapses to one column at ≤880px; the summary moves above the content
  and stays collapsible via native `<details>`.
- Accessibility fixes this phase: a high-contrast focus indicator
  (`--focus-ring`: light inner halo + blue outer ring) that is visible on both
  light and dark surfaces; focus styles extended to links and shell nav items;
  the stepper's incorrect `role="tablist"`/`role="tab"` (no tab panels) replaced
  with `nav` + `aria-current="step"`; mobile drawer given
  `role="dialog"`, `aria-modal`, an accessible label, Escape-to-close and
  initial focus; `prefers-reduced-motion` honoured globally.
- Status is always colour + text/icon, never colour alone.

---

## 10. Existing functionality verified — automatable checks

Run on 2026-12-08 against this working tree:

| Command | Result |
| --- | --- |
| `pnpm verify` | **exit 0** — `generate` + `prisma:validate` + all typechecks + `typecheck:test` + API unit **and** E2E tests (embedded Postgres) + `build` (api + web) + API bundle guard |
| Production web build | **22/22 routes** generated (`apps/web build: ✓ Generating static pages (22/22)`) |
| API bundle guard | `PASS dist/server.js booted; failed on the database, as expected` |
| `pnpm db:migrate:status` | **Database schema is up to date!** (15 migrations) |
| `pnpm smoke` | **5/5 probes passed** (health, readiness, root, anonymous admin → 401, catalogue) |

No behavioural test was deleted or weakened. Colours/markup changed; assertions
were not touched. (A passing static build is not treated as proof the product
works — see §15.)

---

## 11. Business-rule compromises (design vs. existing rules)

Per the brief, where a design request would have conflicted with a business rule,
the **rule was preserved** and the compromise documented:

1. **No client-side price total.** The Stitch summary implies a prominent live
   total; the frontend renders only server `customerTotalMinor` and never
   recomputes. *Compromise:* the summary shows the server value and a
   "refreshquote" hint when stale, rather than a live client number.
2. **No tax/discount line.** The quote DTO has none; none was fabricated.
3. **No payment-success or document-verified state from the browser.** Badges
   reflect only server-returned status.
4. **No fabricated screens/routes.** Where the design implied screens with no
   backend support, they were deferred (see §14) rather than mocked.
5. **Stepper is presentational.** It maps the existing 5-step builder + booking
   state; it does not introduce a new state machine.

---

## 12. Remaining backend / data gaps (do not mock)

These Stitch-implied surfaces were **not** built because the repository exposes
no route, API, or permission for them:

- Machine-owner dashboard, lowbed-provider dashboard (no routes).
- Ops "directory" and "dispute/refund" screens (no routes/APIs).
- `ResponsiveLedgerTable` was delivered as a §5 component but is **not yet
  adopted**: no current screen renders a ledger-style `<table>` (ops screens use
  `.row` lists); the one existing table (`.compare-table` on `/book`) already
  uses controlled horizontal scroll per §5.
- Documented elsewhere: `SMS_WEBHOOK_SECRET` is unset, so the inbound SMS
  check-in webhook is disabled (pre-existing, not frontend).

---

## 13. Manual acceptance journeys — status

The ~19 manual customer/operator/ops journeys were **not** executed in this
environment (no browser automation was run). They require human walkthrough:

- Customer: build order → request quote → confirm → pay → track mobilisation.
- Partner: supplier/operator/lowbed onboarding + document upload.
- Technician: PDI assignment → checklist/evidence → submit.
- Ops: exception queue → booking workspace → milestone/payout actions.

Recommended before sign-off: run these against a seeded local stack
(`pnpm db:start` → `pnpm dev:api` → `pnpm dev:web`), inspecting at the
breakpoints in §9.

---

## 14. Human visual review still required

The following can only be confirmed by a person looking at rendered screens:

1. **Cross-breakpoint visual QA** at 320/375/390/768/1024/1280 px for the shell,
   stepper, order summary, and every migrated page.
2. **Colour/contrast sign-off** of the yellow brand on warm surfaces, and of the
   new focus ring on dark vs. light backgrounds (no automated axe/Lighthouse run
   was performed in this environment).
3. **Stepper semantics UX** — confirm the "navigate to a step" affordance reads
   correctly for blocked/missing/error stages.
4. **Mobile drawer** feel (open/close, Escape, focus trap boundaries).
5. **Density of the ops command centre** after the badge upgrade.

---

## 15. Files changed

**New (10):**
`apps/web/src/components/{MobilisationStepper,PersistentOrderSummary,RoleCommandShell,ResponsiveLedgerTable,StatusBadge}.tsx`,
`apps/web/src/lib/statusLabels.ts`,
`apps/web/src/app/ops/layout.tsx`,
`apps/web/src/app/{not-found,error}.tsx`,
`docs/audit/stitch-integration-final-report.md`,
`docs/audit/stitch-integration-inspection.md`.

**Modified (20):** the 20 `apps/web/src/app/**` files listed in §5–§8 plus
`globals.css` and `layout.tsx`.

**Unrelated:** `docs/operations/abuja-platform-official-guidebook.md` shows as
modified from earlier (non-Stitch) work — not part of this task.

---

## 16. How to reproduce / verify

```bash
pnpm db:start        # embedded Postgres on :5433
pnpm db:migrate:deploy
pnpm dev:api         # http://localhost:4000
pnpm dev:web         # http://localhost:3000
# full gate:
pnpm verify && pnpm db:migrate:status && pnpm smoke
```

---

## Outstanding, outside this task

**AWS Agent Toolkit** setup (profile `aws-machina`, region `eu-north-1`) is
**paused** awaiting your browser sign-in authorization code; no AWS credentials
exist yet. Resume point: complete `aws login`, then
`aws sts get-caller-identity --profile aws-machina`.
