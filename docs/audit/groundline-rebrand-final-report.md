# Groundline — Cosmetic Rebrand Final Report

**Task:** *Cosmetic rebrand to "Groundline"* — Abuja Heavy Machinery & Mobilisation Platform MVP
**Scope:** Product-identity / presentation change only. No behaviour, route, contract, schema, storage, provider, auth, RBAC, or test-architecture change.
**Product name:** Groundline
**Descriptor:** Heavy machinery mobilisation, connected.
**Primary tagline (used):** From machine to mobilisation.

**Final decision: this was a cosmetic-only rebrand — yes.**

---

## 1. Files changed

All edits are visible text, presentation metadata, or copy that renders to end users. No route, API module, prop, DTO, or type was touched.

| File | What changed |
| --- | --- |
| [apps/web/src/app/layout.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/layout.tsx#L5-L9) | Root `title` + `description`. |
| [apps/web/src/app/page.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/page.tsx#L84) | Nav wordmark (L84), hero tagline (L109), footer brand (L320). |
| [apps/web/src/app/login/page.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/login/page.tsx#L103) | Auth wordmark. |
| [apps/web/src/app/signup/page.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/signup/page.tsx#L181) | Both wordmark sites (L181 role-state, L225 done-state). |
| [apps/web/src/app/directory/page.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/directory/page.tsx#L84) | Wordmark (L84, kept `supply directory` sub-label); footer (L205). |
| [apps/web/src/app/operators/[id]/page.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/operators/[id]/page.tsx#L46) | Operator-profile wordmark. |
| [apps/web/src/app/confirm/[token]/page.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/confirm/[token]/page.tsx#L51) | Job-confirmation wordmark. |
| [apps/web/src/components/RoleCommandShell.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/components/RoleCommandShell.tsx#L199) | Desktop sidebar wordmark (L199), mobile bar (L208), mobile drawer (L240). |
| [apps/web/src/components/PlatformDisclaimer.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/components/PlatformDisclaimer.tsx#L28) | Disclaimer body → "Groundline is a marketplace and orchestration platform." |
| [apps/web/src/components/PresentationModeBanner.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/components/PresentationModeBanner.tsx#L17) | Banner label → "Groundline Presentation Mode". |
| [packages/db/prisma/seed.ts](file:///home/Sarugami/Documents/ProjectX/packages/db/prisma/seed.ts#L361) | SMS OTP template **body** text only (`key: "otp.login"` unchanged). |
| [docs/operations/presentation-mode.md](file:///home/Sarugami/Documents/ProjectX/docs/operations/presentation-mode.md#L58) | Quoted banner copy updated to match the rendered banner. |
| [docs/operations/local-presentation-runbook.md](file:///home/Sarugami/Documents/ProjectX/docs/operations/local-presentation-runbook.md#L3) | Product-name note + banner quote + 2 rehearsal-script lines (owner guide kept accurate). |

---

## 2. Visible brand references changed

- Public landing nav wordmark, hero tagline, footer brand.
- Login and sign-up wordmarks (both signup states).
- Authenticated `RoleCommandShell` wordmark: desktop sidebar, mobile bar, mobile drawer.
- Directory, operator-profile, and job-confirmation wordmarks.
- Platform disclaimer body.
- Presentation Mode banner label.
- Sign-in OTP SMS body ("Your Groundline verification code is …").
- Browser tab title and default metadata description.

**Tagline:** the hero now uses the **primary** tagline *"From machine to mobilisation."* (previously "Every part of the job, connected."). One tagline, used once.

---

## 3. Metadata changed

- **Root layout `<title>`:** `Groundline — Heavy machinery mobilisation, connected.`
- **Root layout `description`:** `Groundline connects customers, machines, operators, inspection, delivery, and payment in one coordinated mobilisation platform.`
- **Verified live and in the production build:** the served page and the built route HTML emit `<title>Groundline — Heavy machinery mobilisation, connected.</title>`.
- **Theme colour** `#f7f4ec` left unchanged (part of the visual system).
- **Not present, therefore not changed:** Open Graph / Twitter-X card metadata, web-app manifest, favicon/app-name metadata, canonical URLs (the repo has no `public/` folder and no manifest).

---

## 4. Assets changed

**None.** The product uses a **text-only wordmark**; "Groundline" was substituted into the existing `<h1>`/`<h2>`/`<span>` markup. Existing CSS classes (`.brand`, `.nav .brand`, `.rcs-sidebar-brand`, `.rcs-mobile-brand`), dimensions, layout, imports, and file paths are preserved. No logo/SVG, icon font, remote image dependency, or asset URL was added or changed.

---

## 5. Old brand references intentionally left unchanged, and why

Classified per the audit. **No internal technical identifier was altered.**

1. **Geographic / functional "Abuja" references (keep)** — hero eyebrow "Abuja FCT & corridors", coverage copy, address placeholders, image alt text. These denote the pilot's geography, not the product name.
2. **Legal / compliance text (owner/legal review)** — `trading as "Abuja Machinery"` in [legal/customer-terms-of-service.md](file:///home/Sarugami/Documents/ProjectX/legal/customer-terms-of-service.md#L10) and [legal/agreement-register.md](file:///home/Sarugami/Documents/ProjectX/legal/agreement-register.md#L10) (registered legal entity), plus the document title in [legal/agreement-register.md](file:///home/Sarugami/Documents/ProjectX/legal/agreement-register.md#L1). Not product-brand references.
3. **Seed organisation display name (owner review)** — [seed.ts](file:///home/Sarugami/Documents/ProjectX/packages/db/prisma/seed.ts#L385) `name: "Abuja Machinery Platform"` (identifier `org_platform` unchanged). Seeded data value; left as-is to avoid altering seed data.
4. **Environment-variable values / provider config (keep)** — `.env.example`, `.env.production.example`, `.env.staging.example` header comments; `SENDGRID_FROM_NAME="Abuja Heavy Machinery"` in `DEPLOYMENT.md`.
5. **Developer/repo metadata + schema (keep)** — root `package.json` description, [schema.prisma](file:///home/Sarugami/Documents/ProjectX/packages/db/prisma/schema.prisma#L2) header comment.
6. **Documentation / source-of-truth (keep)** — `README.md`, `ARCHITECTURE.md`, `DEPLOYMENT.md`, `DATA_MODEL.md`, `USE_CASES.md`, `SEQUENCE_DIAGRAMS.md`, `STATE_MACHINES.md`, `API_REFERENCE.md`, `INTEGRATIONS.md`, `abuja-heavy-machinery-dev-plan.md`, `docs/operations/abuja-platform-*.md`, and the historical reports under `docs/audit/` (including the earlier [Rivet rebrand report](file:///home/Sarugami/Documents/ProjectX/docs/audit/rivet-rebrand-final-report.md), which is a historical record).
7. **Internal identifiers (keep)** — API smoke service name `abuja-machinery-api`, `org_platform`, template `key: "otp.login"`, and all package/workspace names (`@abuja/*`).

---

## 6. Confirmation: route paths were not changed

Confirmed. The production web build generated **22/22 static pages** with the **identical route table** (`/`, `/book`, `/checkin`, `/confirm/[token]`, `/dashboard`, `/directory`, `/login`, `/operators/[id]`, `/ops`, `/ops/compliance`, `/ops/config`, `/ops/finance`, `/ops/flags`, `/ops/jobs`, `/ops/observability`, `/ops/pilot`, `/ops/technicians`, `/partners`, `/pdi`, `/pdi/[id]`, `/signup`, `/technician`). No URL path, dynamic parameter, or route name changed.

## 7. Confirmation: API contracts were not changed

Confirmed. No file under `apps/api` was modified. No endpoint, payload, DTO, type, or client method changed. `pnpm smoke` exercised the live API unchanged → **5/5 probes passed** (liveness, readiness, root, anonymous 401, public catalogue).

## 8. Confirmation: database models and migrations were not changed

Confirmed. No table, column, Prisma model, migration, or seed identifier changed. `pnpm db:migrate:status` → **15 migrations found, "Database schema is up to date!"**. The only seed edit is the OTP SMS **body** string.

## 9. Confirmation: environment variables and provider identifiers were not changed

Confirmed. No env-var **name** changed; no value changed except the visible in-product OTP message body (seed data, not an env var). AWS/S3, Paystack, and messaging-provider identifiers, storage bucket/object-key prefixes, token/localStorage keys, cookie names, feature-flag keys, and role/permission values are unchanged.

## 10. Confirmation: Presentation Mode behaviour was preserved

Confirmed. Only the **visible banner label** changed. The banner body, the `isPresentationMode` gate, the `APP_MODE=standard|presentation` flag, demo data, synthetic roles, disabled AWS/S3, disabled KYC upload, disabled live payments, disabled external notifications, and the production safety guard are all unchanged. Presentation Mode was **not** enabled or disabled by this task.

---

## 11. Verification commands run and actual results

Run from `/home/Sarugami/Documents/ProjectX`:

| Command | Result |
| --- | --- |
| `pnpm verify` | **exit 0** — generate + validate + typecheck + typecheck:test + API unit tests + web build **22/22 pages** (identical route table) + API bundle guard **PASS** (`dist/server.js` booted, exited on the database as expected). |
| `pnpm db:migrate:status` | **exit 0** — "15 migrations found … Database schema is up to date!" |
| `pnpm smoke` | **exit 0** — **5/5 probes passed** against `http://localhost:4000`. |
| Web production build | Covered by `pnpm verify` `build` (✓ 22/22). |
| Live check (dev server) | `GET /` → **200**, `<title>Groundline — Heavy machinery mobilisation, connected.</title>`, wordmark `<h1>Groundline</h1>`, stylesheet → **200 text/css** (renders styled). |

### Manual confirmations

1. Browser tab title displays Groundline — **yes**.
2. Landing page displays Groundline — **yes** (served + built).
3. Login and sign-up display Groundline — **yes**.
4. Authenticated shell displays Groundline — **yes** (`RoleCommandShell` ×3 sites).
5. Customer order builder still works — **yes** (route/asset unchanged; build clean).
6. Operator, partner, PDI, technician, ops pages still load — **yes** (all routes in the 22-page build).
7. Presentation Mode banner uses Groundline — **yes** (`Groundline Presentation Mode`).
8. URL paths unchanged — **confirmed** (§6).
9. API calls unchanged — **confirmed** (§7).
10. Roles/permissions unchanged — **confirmed** (§9).
11. KYC/storage/payment/booking/PDI/dispatch/payout/dispute/refund behaviour unchanged — **confirmed** (§7–§10).
12. Wordmark does not clip on mobile — **verified by inspection** ("Groundline" is one word, shorter than the layout's allowed width; identical CSS classes, no width/padding/overflow rule changed).
13. No old user-facing brand remains — **confirmed**; zero "Rivet" and zero old-brand strings remain under `apps/web/src` (only geographic "Abuja" coverage copy remains).
14. Internal technical identifiers unchanged — **confirmed** (§9).

E2E: no E2E runner is configured in this repo; none was added or changed.

---

## 12. Remaining user-facing references requiring owner / legal review

- **Legal entity text** — `trading as "Abuja Machinery"` in the two `legal/*.md` files. Renaming the registered entity requires owner/legal action, not a cosmetic edit.
- **Email sender display name** — `SENDGRID_FROM_NAME="Abuja Heavy Machinery"` (`DEPLOYMENT.md`). User-visible in outbound email "From" names, but a provider config value; owner should decide whether to change it to "Groundline" in the deployment environment.
- **Seed organisation display name** — `"Abuja Machinery Platform"` (`seed.ts:385`). Owner may wish to update the display name (identifier `org_platform` must stay).
- **Developer documentation** — `README`/architecture/deployment/user-guide set still carries the old platform name (internal docs, not in-product copy; optional).

---

## 13. Human visual review still required

- Confirm the "Groundline" wordmark renders without clipping at 320 / 375 / 390 / 768 / 1024 / 1280 px in a real browser (automated HTML inspection is not a substitute).
- Confirm the new hero tagline ("From machine to mobilisation.") reads well in the live hero layout.
- Confirm the Presentation Mode banner wraps gracefully on narrow viewports.
- Confirm the identity still reads as the existing construction system (brand yellow `#FFCC00`, warm off-white surfaces, charcoal nav/text, concrete-grey borders) with no unintended interface change.

---

### Final decision

This was a **cosmetic-only rebrand: yes.** The application now presents itself to users as **Groundline** (descriptor *"Heavy machinery mobilisation, connected."*, tagline *"From machine to mobilisation."*), while all routes, logic, APIs, data, migrations, security controls, integrations, storage paths, environment/provider identifiers, and internal technical identifiers remain **unchanged**.
