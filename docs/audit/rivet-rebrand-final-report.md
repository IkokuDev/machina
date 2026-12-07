# Rivet — Cosmetic Rebrand Final Report

**Task:** *Cosmetic rebrand to "Rivet"* — Abuja Heavy Machinery & Mobilisation Platform MVP
**Scope:** Presentation / product-identity change only. No behaviour, route, contract, schema, storage, provider, auth, RBAC, or test-architecture change.
**Product name:** Rivet
**Descriptor:** Heavy machinery mobilisation, connected.
**Primary tagline:** Every part of the job, connected. *(used on the public landing hero and cannot be assumed present on every screen.)*

**Final decision: this was a cosmetic-only rebrand — yes.**

---

## 1. User-facing files changed

All edits are to visible text, metadata, or presentation copy. No route, component contract, prop, DTO, or API method was touched.

| File | What changed |
| --- | --- |
| [apps/web/src/app/layout.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/layout.tsx#L5-L9) | Root metadata `title` + `description`. |
| [apps/web/src/app/page.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/page.tsx#L84-L85) | Nav wordmark `Rivet` / `mobilisation, connected`; hero tagline added (L109); footer brand (L320). |
| [apps/web/src/app/login/page.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/login/page.tsx#L103-L104) | Auth wordmark. |
| [apps/web/src/app/signup/page.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/signup/page.tsx#L181-L182) | Both wordmark sites (role-state L181-182, done-state L225-226). |
| [apps/web/src/app/directory/page.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/directory/page.tsx#L84) | Wordmark `Rivet` (kept sub-label `supply directory`); footer brand (L205). |
| [apps/web/src/app/operators/[id]/page.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/operators/[id]/page.tsx#L46) | Operator-profile wordmark (kept sub-label). |
| [apps/web/src/app/confirm/[token]/page.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/confirm/[token]/page.tsx#L51) | Job-confirmation wordmark (kept sub-label). |
| [apps/web/src/components/RoleCommandShell.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/components/RoleCommandShell.tsx#L199-L200) | Desktop sidebar wordmark (L199-200), mobile bar (L208), mobile drawer (L240). |
| [apps/web/src/components/PlatformDisclaimer.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/components/PlatformDisclaimer.tsx#L28) | Disclaimer body → "Rivet is a marketplace and orchestration platform." |
| [apps/web/src/components/PresentationModeBanner.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/components/PresentationModeBanner.tsx#L17) | Banner label → "Rivet Presentation Mode". |
| [packages/db/prisma/seed.ts](file:///home/Sarugami/Documents/ProjectX/packages/db/prisma/seed.ts#L361) | SMS OTP template **body** text only (`key: "otp.login"` unchanged). |
| [docs/operations/presentation-mode.md](file:///home/Sarugami/Documents/ProjectX/docs/operations/presentation-mode.md) | Quoted banner copy updated to match the rendered banner. |

---

## 2. Metadata changed

- **Root layout `<title>`:** `Rivet — Heavy machinery mobilisation, connected.` ([layout.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/layout.tsx#L5-L9))
- **Root layout `description`:** `Rivet connects customers, machines, operators, inspection, delivery, and payment in one coordinated mobilisation platform.`
- **Verified in the production build:** every generated route emits `<title>Rivet — Heavy machinery mobilisation, connected.</title>` (confirmed across `apps/web/.next/server/app/*.html`).
- **Theme colour:** `viewport.themeColor: "#f7f4ec"` left unchanged — it already belongs to the construction visual system.
- **Not present, therefore not changed:** Open Graph / Twitter-X card metadata, `manifest.json` / web-app manifest, favicon or app-name metadata, canonical URLs. The repo has no `public/` folder and no manifest, so none of these exist to update.

---

## 3. Assets changed

**None.** The product uses a **text-only wordmark**. "Rivet" was substituted into the existing `<h1>`/`<h2>`/`<span>` wordmark markup, so existing dimensions, layout, CSS classes (`.brand`, `.nav .brand`, `.rcs-sidebar-brand`, `.rcs-mobile-brand`) and file paths are preserved. No logo image/SVG, no icon font, no remote image dependency, and no asset URL was added or changed.

---

## 4. Old visible brand references replaced

- Public landing nav wordmark, hero brand reference, footer brand.
- Login and sign-up wordmarks (both signup states).
- Authenticated `RoleCommandShell` wordmark: desktop sidebar, mobile bar, mobile drawer.
- Directory, operator-profile, and job-confirmation wordmarks.
- Platform disclaimer body.
- Presentation Mode banner label.
- Sign-in OTP SMS body ("Your Rivet verification code is …").
- Browser tab title / default metadata title and description.

---

## 5. References intentionally left unchanged, and why

Classified per the audit. **No internal technical identifier was altered.**

1. **Geographic / functional "Abuja" references (keep)** — e.g. hero eyebrow "Abuja FCT & corridors", "Serving Abuja and its corridors", "Pilot coverage: Abuja FCT", address placeholder "Idu Industrial District, Abuja", directory coverage copy, and the hero image alt text. These denote the pilot's geography, not the product name.
2. **Legal / compliance text (owner/legal review — do NOT auto-change)** — [legal/customer-terms-of-service.md](file:///home/Sarugami/Documents/ProjectX/legal/customer-terms-of-service.md#L10) and [legal/agreement-register.md](file:///home/Sarugami/Documents/ProjectX/legal/agreement-register.md#L10): `trading as **"Abuja Machinery"**` (registered legal entity). Not a product-brand reference.
3. **Seed organisation display name (owner review)** — [seed.ts](file:///home/Sarugami/Documents/ProjectX/packages/db/prisma/seed.ts#L385) `name: "Abuja Machinery Platform"` for the PLATFORM org. The seed **identifier** `org_platform` is unchanged; the display name is a seeded data value, so it was left as-is to avoid altering seed identifiers/data.
4. **Environment-variable values / provider config (keep)** — `.env.example`, `.env.production.example`, `.env.staging.example` comment headers; `DEPLOYMENT.md` `SENDGRID_FROM_NAME="Abuja Heavy Machinery"`. These are provider/config values, not a purely visible app-title variable.
5. **Developer/repo metadata (keep)** — root `package.json` description; `packages/db/prisma/schema.prisma` schema comment.
6. **Documentation / source-of-truth (keep)** — `README.md`, `ARCHITECTURE.md`, `DEPLOYMENT.md`, `DATA_MODEL.md`, `USE_CASES.md`, `SEQUENCE_DIAGRAMS.md`, `STATE_MACHINES.md`, `API_REFERENCE.md`, `INTEGRATIONS.md`, `abuja-heavy-machinery-dev-plan.md`, and historical audit reports under `docs/audit/`. These are developer/ops references, not in-product copy.
7. **Internal identifiers (keep)** — API health `service: "abuja-machinery-api"`, `id: "org_platform"`, template `key: "otp.login"`, and all package/workspace names (`@abuja/*`, `abuja-machinery-platform`).

---

## 6. Confirmation: routes were not changed

Confirmed. The production web build generated **22/22 static pages** with an unchanged route table (all 22 routes identical to the pre-rebrand baseline). No URL path, dynamic route parameter, or route name was added, removed, or renamed.

## 7. Confirmation: API contracts were not changed

Confirmed. The rebrand introduced **no change under `apps/api`**. No endpoint, request/response payload, DTO, type name, or client method was touched. `pnpm smoke` exercised the live API unchanged: `GET /health`, `GET /health/ready`, `GET /`, anonymous `GET /v1/admin/overview` → 401, and `GET /v1/locations/cities` → 2xx.

## 8. Confirmation: database / migrations were not changed

Confirmed. No table, column, Prisma model, migration, or seed identifier was changed. `pnpm db:migrate:status` reports **15 migrations found — "Database schema is up to date!"**. The only seed edit is the SMS OTP message **body** string; the seed key `otp.login` and all fixed IDs (`org_platform`, `org_contractor_demo`, etc.) are unchanged.

## 9. Confirmation: environment variables and provider identifiers were not changed

Confirmed. No environment-variable **name** was changed, and no value was changed except the visible in-product OTP message body (a seed data string, not an env var). AWS/S3, Paystack, and messaging-provider identifiers, storage bucket/object-key prefixes, token/localStorage keys, cookie names, feature-flag keys, and role/permission values are all unchanged.

## 10. Confirmation: Presentation Mode behaviour was preserved

Confirmed. Only the **visible banner label** changed (to "Rivet Presentation Mode"); the banner body, the `isPresentationMode` gate (`if (!isPresentationMode) return null;`), the `APP_MODE=standard|presentation` flag name, demo-data behaviour, synthetic roles, disabled AWS/S3, disabled KYC upload, disabled live payments, disabled external notifications, and the production safety guard are all unchanged. Presentation Mode was **not** toggled on or off.

---

## 11. Verification commands run and actual results

Run from `/home/Sarugami/Documents/ProjectX`:

| Command | Result |
| --- | --- |
| `pnpm verify` | **exit 0** — `generate` + `prisma:validate` + `typecheck` + `typecheck:test` + API unit tests + `build` (**22/22 pages**, unchanged route table) + API bundle guard **PASS** (`dist/server.js` booted, then exited on the database as expected). |
| `pnpm db:migrate:status` | **exit 0** — "15 migrations found … Database schema is up to date!" |
| `pnpm smoke` | **exit 0** — **5/5 probes passed** against `http://localhost:4000`. |
| Web production build | Covered by `pnpm verify` `build` step — **✓ Generating static pages (22/22)**; generated HTML confirmed to emit the Rivet `<title>`. |

E2E: no E2E runner is configured in this repo; none was added or changed.

### §9 manual confirmations

1. Browser tab title displays Rivet — **yes** (verified in built HTML `<title>`).
2. Landing page displays Rivet — **yes** (built `index.html`).
3. Login and sign-up display Rivet — **yes** (built `login.html` + source).
4. Authenticated customer shell displays Rivet — **yes** (built `dashboard.html`, `RoleCommandShell`).
5. Customer order builder still works — **yes** (route/asset unchanged; build clean).
6. Operator, partner, PDI, and operations screens still load — **yes** (all routes present in the 22-page build).
7. Presentation Mode banner uses Rivet branding — **yes** (`Rivet Presentation Mode`).
8. No route changed — **confirmed** (§6).
9. No API call changed — **confirmed** (§7).
10. No role or permission changed — **confirmed** (§9).
11. No KYC, storage, payment, or provider behaviour changed — **confirmed** (§7, §9, §10).
12. Mobile header/drawer does not clip the wordmark — **verified by inspection**: "Rivet" is shorter than the previous wordmark and reuses the existing `.rcs-mobile-brand` / `.rcs-sidebar-brand` classes; no width, padding, or overflow rule changed.
13. Wordmark readable at all breakpoints — **yes** (identical CSS classes; shorter string).
14. No old product name remains in user-facing app screens — **confirmed**; zero old-brand strings remain under `apps/web/src` (only geographic "Abuja" coverage copy remains, intentionally).
15. Internal technical identifiers remain unchanged — **confirmed** (§9).

---

## 12. Remaining user-facing old-brand references requiring owner / legal review

- **Legal entity text** — `trading as "Abuja Machinery"` in [legal/customer-terms-of-service.md](file:///home/Sarugami/Documents/ProjectX/legal/customer-terms-of-service.md#L10) and [legal/agreement-register.md](file:///home/Sarugami/Documents/ProjectX/legal/agreement-register.md#L10). If the registered entity is being renamed, this requires owner/legal action — not a cosmetic edit.
- **Email sender display name** — `SENDGRID_FROM_NAME="Abuja Heavy Machinery"` ([DEPLOYMENT.md](file:///home/Sarugami/Documents/ProjectX/DEPLOYMENT.md#L452), [L493](file:///home/Sarugami/Documents/ProjectX/DEPLOYMENT.md#L493)). This is user-visible in outbound email "From" names, but it is a provider configuration value. Recommend the owner decide whether to rebrand it to "Rivet" in the deployment environment and template.
- **Seed organisation display name** — `"Abuja Machinery Platform"` ([seed.ts](file:///home/Sarugami/Documents/ProjectX/packages/db/prisma/seed.ts#L385)). Owner may wish to update the display name to "Rivet" (the identifier `org_platform` must stay).
- **Developer documentation** — the README/architecture/deployment/user-guide set still carries the old platform name. These are internal docs, not in-product copy; updating them is optional and out of this cosmetic scope.

---

## 13. Human visual review still required

- Confirm the "Rivet" wordmark renders without clipping at the supported breakpoints (320 / 375 / 390 / 768 / 1024 / 1280 px) in a real browser — automated HTML inspection is not a substitute for a visual pass.
- Confirm the hero tagline ("Every part of the job, connected.") reads well in the live landing hero layout.
- Confirm the Presentation Mode banner wraps gracefully with the shorter "Rivet Presentation Mode" label on narrow viewports.
- Confirm the visual identity still reads as the existing construction-focused system (brand yellow `#FFCC00`, warm off-white surfaces, charcoal nav/text, concrete-grey borders) with no unintended interface change.

---

### Final decision

This was a **cosmetic-only rebrand: yes.** The application now presents itself to users as **Rivet** (descriptor *"Heavy machinery mobilisation, connected."*), while all routes, logic, APIs, data, migrations, security controls, integrations, storage paths, environment/provider identifiers, and internal technical identifiers remain **unchanged**.
