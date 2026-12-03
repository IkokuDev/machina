# Controlled pilot runbook

Workstream K (brief Phase 8). The Abuja pilot is **human-assisted by design**:
a small, deliberately-capped operation whose purpose is to learn, not to scale.
This runbook is the operator's manual — the SOPs, checklists, support scripts,
intake form, scorecard and the controls that the platform enforces.

## What the pilot is for

Prove the end-to-end booking → mobilisation → completion loop on real Abuja jobs
with real suppliers before opening the platform up. The exit gate is the
scorecard (§ below), measured against the MVP acceptance targets (brief §14).

## The controls

The platform enforces three controls on **new bookings only** — arming them never
touches a booking that already exists. They live in a single `pilot_config` row
(`id = "default"`); a **missing row means the controls are off**, so a
freshly-migrated database behaves exactly as before until an operator arms the
pilot.

| Control | Field | Effect |
| --- | --- | --- |
| Concurrent-booking cap | `concurrentBookingCap` | Blocks a new booking when the number of **non-terminal** bookings (anything other than `COMPLETED`/`CANCELLED`/`DECLINED`/`EXPIRED`/`REFUNDED`) is already at the cap. `null` = unlimited. |
| Manual supplier approval | `requireVerifiedSupplier` | Blocks a new booking whose machine's supplier is not `VERIFIED`. |
| Forced PDI | `pdiRequiredAboveMinor` | Bookings at or above this customer total (minor units) raise a `pdi_required` intervention so a pre-delivery inspection is arranged before release. **Advisory — it never blocks the booking.** |

Order of evaluation on the booking path: **cap → supplier verification → PDI**.
The hard blocks report first; the PDI flag is only attached to a booking that is
otherwise allowed. When a booking is blocked the customer receives a `409` whose
message explains which control fired (e.g. "the pilot is capped at 5 concurrent
bookings").

Arming the pilot, in the console (`/ops/pilot`) or via `PATCH /v1/admin/pilot/config`:

- **Start small.** Set the cap to the number of jobs the team can personally
  shepherd at once (the seed default is `5`). Raise it weekly as confidence grows.
- **Keep `requireVerifiedSupplier` on** for the whole pilot. A supplier is
  promoted to `VERIFIED` only after the manual review in the checklist below.
- **Set the PDI threshold** at the value above which an un-inspected failure would
  be unacceptable (the seed default is ₦500,000). `null` disables forced PDI.

## Arm-time SOP (daily)

1. Open **`/ops/pilot`** and confirm the controls read as intended.
2. Review **Needs attention** on `/ops` — every exception links to its booking.
3. Walk the day's bookings through the **dispatch chain** on the booking
   workspace; record anything you did by hand as an intervention (below).
4. Chase outstanding debriefs (see *Debriefs* below) and any `pdi_required`
   interventions that have no completed PDI.
5. Glance at the scorecard; note the first target that is short and work it.

## Manual-supplier-approval checklist

Before setting a supplier to `VERIFIED` (via
`POST /v1/supply/suppliers/:id/verify`):

- [ ] CAC registration sighted and matching the named organisation.
- [ ] Owner ID (NIN/driver's licence) sighted against the named person.
- [ ] Every mandatory compliance document present **and** reviewed
      (`/ops/compliance`); none expiring within 30 days.
- [ ] At least one machine listed, with photos, and its plate/serial verified.
- [ ] A reference call completed and noted as an intervention.
- [ ] If any requirement is missing: leave the supplier `PENDING_VERIFICATION`.

Each approval or rejection is an audited decision; record a one-line
intervention (`kind = "manual_supplier_approval"` or `"supplier_rejection"`) so
the scorecard's story is complete.

## Intake form (new pilot customer)

Capture, then create the org/user from it:

- Company name, CAC number, billing contact + phone.
- Site name, address and (if known) a map pin — see [geospatial.md](geospatial.md).
- Machine class + expected duration; any site-access constraints.
- Who on site confirms arrival; escalation contact.
- Agreed payment route (transfer → verify) and a PO/reference if required.

## Support scripts

**"My booking was refused."** The `409` names the control: *cap* → the pilot is
full for now, offer the next window; *supplier verification* → the machine's
owner is still being reviewed, offer an alternative verified machine.

**"Confirm my booking."** Suppliers/operators confirm via the WhatsApp
confirmation link on the booking workspace. If the link is lost, resend from the
booking workspace; do not confirm on their behalf without an intervention note.

**"When will the machine arrive?"** Read the dispatch chain on the booking
workspace; the next `PENDING` milestone is the next action. Log any change to the
mobilisation window as an intervention.

**"Funds have not been released."** Finance owns release (see
[finance-hardening.md](finance-hardening.md)); above the approval threshold a
second approver is required. Do not bypass the milestone gate — an unapproved
release is a scorecard failure (`unapproved_releases`).

## PDI technician onboarding and verification

A PDI technician self-onboards the same way an operator does, but the account is
**never** made selectable merely because it was created. Only an operations
verification decision sets `status = VERIFIED`, and only a `VERIFIED` technician
with valid credentials can be assigned to an inspection.

**Status vocabulary.** `DRAFT → PENDING_VERIFICATION → VERIFIED` (with
`REJECTED` returning the profile to the technician for correction and
`SUSPENDED` removing it from selectable inventory without deleting history).
Each credential independently carries `PENDING → APPROVED / REJECTED / EXPIRED`.

| Step | Route | Who | Permission |
| --- | --- | --- | --- |
| 1. Sign up choosing "PDI technician" | `POST /auth/verify-otp` with `intent: "PDI_TECHNICIAN"` (web: **`/signup`**) | Technician | — (public) |
| 2. Create / resume the DRAFT profile | `POST /v1/onboarding/technicians`; `PATCH /v1/onboarding/technicians/:id` (web: **`/technician`**) | Technician | `onboarding:self` |
| 3. List own profiles + KYC status | `GET /v1/onboarding/technicians`; `GET /v1/onboarding/me` (web: **`/technician`**) | Technician | `onboarding:self` |
| 4. Add a qualification / credential (optional KYC asset via `POST /v1/assets`) | `POST /v1/onboarding/technicians/:id/credentials` (web: **`/technician`**) | Technician | `onboarding:self` |
| 5. Submit for review | `POST /v1/onboarding/technicians/:id/submit` (web: **`/technician`**) | Technician | `onboarding:self` |
| 6. Review and decide | `POST /v1/supply/technicians/:id/verify` (`{ decision: VERIFIED \| REJECTED \| SUSPENDED, reason? }`) (web: **`/ops/technicians`**) | Operations | `technician:manage` |
| 7. Browse the queue | `GET /v1/supply/technicians` (optional `?status=`); `GET /v1/onboarding/requirements?scope=TECHNICIAN` (web: **`/ops/technicians`**) | Operations | `technician:read` |

**Operations review checklist.** Before setting a technician to `VERIFIED`:

- [ ] KYC identity document sighted and matching the named person.
- [ ] Every **required** credential for the scope present (`TECHNICIAN` scope,
      e.g. `TECHNICIAN_CERTIFICATION`) and its expiry in the future.
- [ ] Service areas match where the technician will actually work (Abuja
      corridors today).
- [ ] Credential documents opened through the expiring signed URL
      (`GET /v1/assets/:id/url`), never a public link.
- [ ] If anything is missing: `REJECTED` with a reason, so the technician sees
      exactly what to correct and can resubmit.

Each decision writes an append-only `technician.verification_decided` audit
event recording the actor, the before/after status and the reason. Submission
writes `technician.submitted`; creation writes `technician.created`; each
credential writes `technician.credential_uploaded`.

**Selection is enforced on the server** (Parts 3 §9 and 4 §10) in a single
eligibility gate used by both the customer order builder (quote selection) and
operations (PDI assignment). A technician is selectable only when the profile is
`VERIFIED`, holds no expired credential, and is not already committed to an
overlapping booking. A customer, supplier or API client cannot bypass this by
crafting a request — assignment returns `409` (`error.details.code =
"TECHNICIAN_NOT_ELIGIBLE"`, with the individual issues: `TECHNICIAN_NOT_FOUND`,
`TECHNICIAN_NOT_VERIFIED`, `TECHNICIAN_CREDENTIAL_EXPIRED`,
`TECHNICIAN_UNAVAILABLE`).

**Environment requirement.** Technicians upload KYC/credential **documents**.
Documents are stored privately and served only through expiring signed URLs. Do
not collect genuine production KYC until the production object-storage bucket is
validated (see [object-storage.md](object-storage.md)); in the pilot, review from
the seeded/held documentation the owner has collected.

## Technician pre-delivery inspection (PDI)

The technician-facing inspection workflow, end to end. Every route needs an
authenticated PDI technician; access is enforced on the server (an unassigned
technician or a tenant is refused), not only in the UI.

| Step | Route | Permission |
| --- | --- | --- |
| 1. Receive the assignment | SMS/WhatsApp message carrying `{WEB_PUBLIC_URL}/pdi/<orderId>` | — |
| 2. Open the list of assigned inspections | `GET /v1/pdi/assigned` (web: **`/pdi`**) | `pdi:read` |
| 3. Open one inspection (booking reference, machine, site, schedule, checklist) | `GET /v1/pdi/:id` (web: **`/pdi/<id>`**) | `pdi:read` |
| 4. Accept / start the inspection | `POST /v1/pdi/:id/accept` | `pdi:submit` |
| 5. Upload evidence | `POST /v1/assets` (`kind: PHOTO\|VIDEO\|DOCUMENT`, base64 payload) | `onboarding:self` |
| 6. Submit the checklist (pass/fail) | `POST /v1/pdi/:id/submit` | `pdi:submit` |

1. **Receiving and opening an assignment.** Payment on a booking that requires an
   inspection auto-raises the `PDIOrder` (`SCHEDULED`) and notifies the assigned
   technician with a link to **`/pdi/<orderId>`**. The link uses the configured
   public web URL (`WEB_PUBLIC_URL`), never `localhost`, and requires a signed-in
   technician — it carries only the order id, so it leaks no checklist or booking
   data to an unauthenticated visitor. The technician signs in and lands on the
   inspection.
2. **Accepting and starting.** Opening the inspection shows a **Start inspection**
   action. It moves the order `SCHEDULED → IN_PROGRESS`, stamps `startedAt`,
   records the acting technician, and writes an append-only `pdi.started` audit
   event. The action is idempotent: pressing it twice changes nothing and writes
   no second event. A cancelled, refunded, expired, failed, passed or
   already-completed inspection cannot be started (`409`,
   `error.details.code = "PDI_NOT_ACCEPTABLE"` or `"PDI_BOOKING_CLOSED"`).
3. **Completing and submitting.** The technician ticks each checklist item,
   optionally adds a note, attaches evidence (a signed, expiring URL is minted
   server-side), and submits. A single failed item fails the whole inspection
   (`FAILED`); otherwise it is `PASSED`. Submission advances the booking:
   `PDI_PENDING → DISPATCH_READY` on a pass, `PDI_PENDING → PDI_FAILED` on a fail.
4. **When a PDI fails.** The booking enters `PDI_FAILED`, which **cannot reach
   dispatch** and **cannot be force-overridden** to `DISPATCH_READY` — the gate
   refuses it (`409`). Operations resolves it through one of the approved paths
   only: **swap** the machine (`SWAP_REQUIRED`), **cancel**, **refund**, or a
   formal **waiver**.
5. **Supervised fallback (retained).** An authorised operator may still submit or
   waive an inspection directly on the booking workspace, for cases where the
   customer supplied their own report:
   - Submit on the technician's behalf → `POST /v1/pdi/:id/submit` (a platform
     user holding `pdi:submit`).
   - Waive → `POST /v1/bookings/:id/pdi/waive` with a **mandatory reason**; the
     approver identity and reason are recorded on the order and an append-only
     `pdi.waived` audit event is written. A waiver is a recorded decision, never a
     silent bypass.
   Every fallback is recorded as an intervention (`kind =
   "manual_pdi_fallback"`) so the scorecard story is complete.
6. **A broken notification link.** If a technician reports the PDI link does not
   open, first confirm they are signed in (the link is authenticated by design —
   a logged-out visit is expected to bounce to login). If the order id in the URL
   does not resolve, read the order id off the booking workspace and re-send the
   `/pdi/<orderId>` link. Never paste a raw `localhost` or old-staging link into a
   message. Correct the root cause by confirming `WEB_PUBLIC_URL` matches the
   deployment's public web origin.

## Responding to expiring and expired documents

A durable sweep (`sweep.document_expiry`, every 6 hours) finds supplier
compliance documents and operator credentials that are **expired** or expiring
within **30 / 14 / 7 days**, writes one append-only `document.expiry_alerted`
event per (document, window), and raises a `document_expiring` exception on the
command centre (`/ops`). Alerts never contain the document number or contents.

- **Daily:** open `/ops`, work the `document_expiring` rows. Each row names the
  document and owner and links to `/ops/compliance`.
- **Inside 30 days:** ask the supplier/operator for a renewal before the current
  document lapses. Do not suspend a supplier automatically — the platform does not
  do that; a human decides.
- **Expired:** treat the supplier as non-compliant for new bookings until the
  renewal is reviewed and approved. If the machine's supplier is no longer
  acceptable, follow the manual approval checklist above; record the decision as
  an intervention.
- **No documents to warn about** is reported honestly (the sweep records a zero
  summary); it is not an error.

> `ComplianceDocument.expiresAt`, `OperatorCredential.expiresAt` and
> `TechnicianCredential.expiresAt` are first-class expiry fields today. The
> technician credential expiry is enforced at selection time by the eligibility
> gate (an expired credential blocks new assignments), but the scheduled
> document-expiry sweep still only alerts on supplier compliance documents and
> operator credentials — extending it to technician credentials is a deferred
> enhancement (see *Known gaps*). Machine and lowbed records carry no dedicated
> expiry column.

## The scorecard

`GET /v1/admin/pilot/scorecard` (or the console) measures the MVP acceptance
targets (brief §14). Each figure is derived live from the rows that produce it,
so every number traces back to the transactions behind it.

| Target | Comparator | Measured from |
| --- | --- | --- |
| Verified machines ≥ 20 | gte | `machine.status = PUBLISHED` |
| Verified operators ≥ 10 | gte | `operator_profile.status = VERIFIED` |
| Lowbed providers ≥ 5 | gte | `lowbed_vehicle.status = VERIFIED` |
| PDI technicians ≥ 3 | gte | `technician_profile.status = VERIFIED` |
| Completed pilot bookings ≥ 10 | gte | `booking.status = COMPLETED` |
| Requests answered < 15 min ≥ 90% | gte | earliest participant response − booking `createdAt` |
| Dispatches on time ≥ 80% | gte | `dispatchedAt ≤ startAt` |
| Auditable bookings = 100% | gte | completed bookings with an invoice **and** a payout |
| Unapproved releases = 0 | lte | paid payouts whose `HANDOVER_ACCEPTED` milestone is not `COMPLETED` |

> **Proxies.** `auditable_bookings_pct` and `unapproved_releases` are *proxies*
> for the acceptance wording — they are advisory signals, not the financial
> controls themselves. Workstream F owns the hard controls; see
> [finance-hardening.md](finance-hardening.md).

## Debriefs and interventions

- **Debriefs** — after every completed booking, record a customer and a supplier
  debrief (`rating` 1–5, optional recommend flag + notes). A debrief upserts on
  `(booking, party)`, so a re-record corrects the previous one. The console shows
  *debrief coverage* (completed vs. debriefed) so the gap is visible.
- **Interventions** — every time a human does something the platform did not do
  (a manual approval, an exception resolved by phone, a paused job), log it
  (`kind`, `summary`, optional `detail`). The pilot's value is in this log.

## API surface

All routes are **platform-staff only** and gated by `pilot:read` / `pilot:manage`.

| Method & path | Purpose |
| --- | --- |
| `GET /v1/admin/pilot` | Console overview: config + scorecard + debrief coverage + recent interventions & debriefs. |
| `GET /v1/admin/pilot/scorecard` | The scorecard alone. |
| `PATCH /v1/admin/pilot/config` | Arm / adjust the controls (optional `reason`). |
| `GET /v1/admin/pilot/interventions?bookingId=&kind=&limit=` | List interventions. |
| `POST /v1/admin/pilot/interventions` | Record an intervention. |
| `GET /v1/admin/pilot/debriefs?bookingId=&limit=` | List debriefs. |
| `POST /v1/admin/pilot/debriefs` | Record a debrief. |

Operations console: **`/ops/pilot`** (linked from `/ops`).

## Data model

- `pilot_config` — singleton (`id = "default"`): `concurrentBookingCap`,
  `requireVerifiedSupplier`, `pdiRequiredAboveMinor`, `updatedById`, timestamps.
- `pilot_debrief` — `bookingId` → `booking`, `partyType` (`DebriefParty`),
  `rating`, `wouldRecommend`, `notes`, `recordedById`; unique on
  `(bookingId, partyType)`.
- `pilot_intervention` — optional `bookingId`, `kind`, `summary`, `detail`,
  `actorUserId`; indexed on `bookingId` and `(kind, createdAt)`.

Every config change, debrief and intervention writes an append-only `AuditEvent`
(`pilot.config_updated` / `pilot.debrief_recorded` / `pilot.intervention_logged`)
and emits `pilot_config_changed` / `pilot_debrief_recorded` /
`pilot_intervention_logged` analytics events.

## Configuration

**No provider credentials.** The pilot controls are database rows; the scorecard
and logs are derived from live rows. The document-expiry sweep reads three
optional, non-secret environment variables (defaults shown):

| Variable | Default | Meaning |
| --- | --- | --- |
| `DOCUMENT_EXPIRY_WARN_DAYS_30` | `30` | Outer "expiring soon" window (days) |
| `DOCUMENT_EXPIRY_WARN_DAYS_14` | `14` | Middle window (days) |
| `DOCUMENT_EXPIRY_WARN_DAYS_7` | `7` | Inner window (days) |

See [.env.example](file:///home/Sarugami/Documents/ProjectX/.env.example) and
[secrets-and-configuration.md](secrets-and-configuration.md).

## Verify

```bash
pnpm generate
pnpm typecheck
pnpm db:migrate        # applies 20261201210000_add_pilot_tooling
pnpm db:seed           # arms the pilot (cap 5, verified suppliers, PDI > ₦500,000)
pnpm --filter @abuja/api test:unit   # pilot.test.ts, expiry.test.ts, payout-policy.test.ts, deep-links.test.ts
pnpm --filter @abuja/api test:e2e    # pilot-tooling.test.ts, pdi-gate.test.ts, technician-onboarding.test.ts, technician-pdi.test.ts, payout-release-guards.test.ts, document-expiry.test.ts
pnpm build
```

## Rollback

Additive. To stop enforcing the controls, set `concurrentBookingCap` to `null`,
`requireVerifiedSupplier` to `false` and `pdiRequiredAboveMinor` to `null` — or
delete the `pilot_config` row, which is equivalent to "controls off". Dropping
`pilot_intervention`, then `pilot_debrief`, then `pilot_config` (and the
`DebriefParty` enum) removes the feature entirely; the booking path degrades to a
no-op because a missing config row disables every control.

The technician PDI workflow, the payout-release guard and the document-expiry
sweep are all additive and independently disableable — see the rollback note in
[finance-hardening.md](finance-hardening.md) and
[background-jobs.md](background-jobs.md). To silence the expiry sweep without a
deploy, set the three `DOCUMENT_EXPIRY_WARN_DAYS_*` windows to `1` so only
already-expired documents alert.

## Known gaps

- Technician credentials (`TechnicianCredential.expiresAt`) now block new
  assignment when expired, but the scheduled document-expiry sweep does not yet
  alert on them; only supplier compliance documents and operator credentials feed
  the sweep today. Machine and lowbed records carry no dedicated expiry column.
- The scorecard's auditability and unapproved-release figures are proxies
  (above); the hard financial controls live in Workstream F.
- Object-storage retention purge and the scheduled digest remain deferred.

## Requires operator / legal / field validation

- The **cap**, the **PDI threshold** and the **verification checklist** are
  operational judgements; revisit them at every pilot review.
- Debrief questions and the review policy for `pdi_required` interventions need
  a human owner.
- Whether any pilot copy must avoid the word "escrow" remains a legal-review
  question (see [finance-hardening.md](finance-hardening.md)).
