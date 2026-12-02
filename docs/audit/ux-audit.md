# UX & Product Audit — Sign-up, Order Builder, Operator Profiles

> Date: **2026-12-02** · Brief: *UX and Product Correction — Signup, Custom Equipment
> Order Builder, and Professional Operator Profiles* §1.
> Read-only inspection. No navigation or step state was changed before this audit
> and its regression tests were written.

The brief identifies three experience problems: (1) no obvious sign-up path,
(2) the flow doesn't feel like building a custom equipment order, (3) operators
aren't presented as credible professional service providers. This document records
exactly how the current product behaves so the fix is evidenced, not assumed.

---

## 1. Landing page and primary call-to-action

File: [page.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/page.tsx)

- **Primary CTA:** `Get an instant quote` → `/book` (hero, band). Secondary:
  `Sign in` → `/login` (or `/dashboard` if a token exists).
- **Nav links:** How it works · Pricing · Directory · Coverage · `Sign in`.
- **Footer:** copyright + a pilot disclaimer only — **no CTAs**.
- **Finding P1: there is no "Create account" CTA anywhere** — not in nav, hero or
  footer. The only account entry is the `Sign in` button, which lands on a screen
  that is simultaneously sign-in and sign-up (see §4). A first-time visitor has no
  obvious way to register.

## 2. Unauthenticated discovery

- `/` and `/directory` are **public** and call public endpoints
  (`/v1/locations/cities`, `/v1/catalogue/categories`, `/v1/directory/*`).
- `/book` renders publicly but its `useEffect` hard-redirects to `/login` when
  `getAccessToken()` is null ([book/page.tsx#L93-L97](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/book/page.tsx#L93-L97)).
  **Any partially completed configuration is client state and is lost** — there is
  no draft persistence, and `router.replace("/login")` carries no return path.
- **Finding P2: a user who starts an order and is bounced to sign-in cannot return
  to their draft.** The brief's acceptance criterion "return to the same draft" is
  not met.

## 3. Login / OTP / sign-up / account creation

Files: [login/page.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/login/page.tsx),
[identity/routes.ts](file:///home/Sarugami/Documents/ProjectX/apps/api/src/modules/identity/routes.ts),
[identity/service.ts](file:///home/Sarugami/Documents/ProjectX/apps/api/src/modules/identity/service.ts)

- One screen, two states: `phone` → `code`. Copy says only "Sign in".
- `verifyOtp` **creates the account on first verify**
  ([service.ts#L91-L101](file:///home/Sarugami/Documents/ProjectX/apps/api/src/modules/identity/service.ts#L91-L101)):
  new phone → `createUserWithIndividualOrg` → INDIVIDUAL org + `CUSTOMER` role.
  So registration already works, but it is **indistinguishable from sign-in**.
- The API already accepts an optional `fullName` on `verify-otp`, but the login
  page **never sends it** ([schemas.ts#L7-L11](file:///home/Sarugami/Documents/ProjectX/apps/api/src/modules/identity/schemas.ts#L7-L11)).
  New users are silently named "New Contractor".
- After verify it always does `router.replace("/dashboard")`. **There is no explicit
  success state, no "what happens next", and no role selection.**
- **Finding P3:** registration intent is not captured. A supplier or operator who
  signs up is funnelled into a customer dashboard.

## 4. `/book` flow and its five steps

File: [book/page.tsx](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/book/page.tsx)

One long scrolling page with section headings `1`, `1b`, `2`, `3`, `4`, `5`:

| Heading | Content |
| --- | --- |
| `1 · Choose machine & window` | machine `<select>`, start/end dates |
| `1b · Delivery site (optional)` | geocode + manual distance |
| `2 · Pick your operator` | operator source + platform operator `<select>` |
| `3 · Mobilisation & extras` | lowbed checkbox, PDI checkbox |
| `4 · Itemised quote` | pricing lines, hold, request confirmation |
| `5 · Booking {ref}` | status, participants, pay now |

- **Finding P4: it is a form, not a builder.** There is no progress indicator, no
  persistent summary, no per-step continue/back. The `1b` heading exposes internal
  numbering.
- `currentStep: 5` is hard-coded when the quote is created
  ([book/page.tsx#L195](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/book/page.tsx#L195)) —
  the API's step model is unused by the UI.
- **Finding P5: internal vocabulary leaks to the customer** — "Reserve machine
  (temporary hold)", "Priced with policy version …", "escrow", "Request
  confirmation from suppliers", participant `partyType` rows. The brief explicitly
  forbids exposing "quote session", "hold", "participant".

## 5. Quote summary and price presentation

- The itemised lines **do exist** and are a genuine strength
  ([book/page.tsx#L454-L475](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/book/page.tsx#L454-L475)):
  line items, subtotal, convenience fee, total, deposit, mobilisation distance.
- Gaps: the machine / operator / inspection / delivery components are **not grouped
  as an order**; there is no "selected vs pending" status per component; expiry is
  shown only as a raw "Held until <time>"; no explanation of what happens next.

## 6. Operator data model and profile endpoints

Schema: [schema.prisma#L536-L615](file:///home/Sarugami/Documents/ProjectX/packages/db/prisma/schema.prisma#L536-L615)
API: [onboarding/routes.ts](file:///home/Sarugami/Documents/ProjectX/apps/api/src/modules/onboarding/routes.ts),
[directory/routes.ts](file:///home/Sarugami/Documents/ProjectX/apps/api/src/modules/directory/routes.ts)

`OperatorProfile` today carries: `fullName`, `phoneE164`, `status`,
`primaryCityId`, and relations `credentials`, `serviceAreas`, `competencies`
(machine classes), `rates`.

**Missing entirely** (all required by brief §5–§7): profile photo, headline,
professional summary, years of experience, languages, availability status,
work-history/experience entries, credential expiry surfacing per competency,
ratings, completed-job counts, reviews tied to completed bookings, public/private
visibility control, admin-only verification notes.

The directory endpoint returns only `fullName`, `supplier`, `dailyRateMinor`,
competency chips and service-area chips — **anonymous rows with no photo, no
experience, no rating** (the exact anti-pattern the brief names).

## 7. Machine-owner and supplier experiences

- `/partners` and the onboarding API (`/v1/onboarding/*`) support supplier
  profile + KYC docs, machine listings + photos + rate cards, operator profiles
  + credentials, lowbed registration. This is functional and reasonably complete.
- **Finding P6:** it is a **customer-authenticated** surface (any signed-in user
  has `onboarding:self`), reached via `/partners`. There is no distinct "Join as a
  supplier / Join as an operator" entry point or role framing on the public site.

## 8. Mobile layout and responsive breakpoints

File: [globals.css](file:///home/Sarugami/Documents/ProjectX/apps/web/src/app/globals.css)

- Breakpoints: `880px`, `620px`, `560px`. Design tokens are dark-industrial
  (`--bg #0b1220`, `--accent #f5a623`).
- The site nav is a flex row; on mobile it wraps but there is **no sticky step
  indicator and no sticky price summary** — both required by brief §4.

## 9. Existing tests covering booking and authentication

| Area | Coverage |
| --- | --- |
| Auth | exercised **indirectly** as a helper in every e2e file (`request-otp` → `verify-otp` → bearer), plus `failure-paths.test.ts` covers wrong code, invalid/expired token, unauthenticated `/me`. |
| Booking | `happy-path.test.ts` locks the full onboarding→quote→hold→booking→pay→PDI→dispatch→check-in→payout path. |

- **Finding P7: there is no dedicated test for sign-up semantics** — no assertion
  that a new user gets an organisation and role, that `fullName` is persisted, or
  that registration intent routes to the right onboarding path. Nothing guards the
  behaviour we are about to change.

## 10. Findings → workstream mapping

| # | Finding | Brief section |
| --- | --- | --- |
| P1 | No "Create account" CTA | §2 |
| P2 | Draft lost across auth; no return path | §2 |
| P3 | Sign-up indistinguishable from sign-in; no role intent | §2 |
| P4 | `/book` is a form, not a guided builder | §3.1 |
| P5 | Internal vocabulary leaks to customers | §3, §4 |
| P6 | No distinct supplier/operator entry or role framing | §2 |
| P7 | No sign-up regression tests | §1, §9 |
| — | Operator profiles lack photo/headline/experience/ratings/reviews | §5, §6, §7 |

## 11. Regression baseline to preserve

Before changing navigation or step state, the following behaviours are locked by
the new `apps/api/test/e2e/ux-auth.test.ts` suite:

1. `request-otp` → `verify-otp` creates a User, an Organisation and a CUSTOMER
   role assignment on first verify.
2. `fullName` supplied at verify is persisted on the user.
3. Registration intent (`CUSTOMER` / `SUPPLIER` / `OPERATOR`) selects the
   organisation type and the granted role.
4. Existing sign-in (returning phone) is unchanged: no new org, no duplicate role.
5. Protected routes still reject anonymous / invalid tokens.

Plus the untouched `happy-path.test.ts` booking flow.
