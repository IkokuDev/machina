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

**No environment variables and no provider credentials.** The pilot controls are
database rows; the scorecard and logs are derived from live rows.

## Verify

```bash
pnpm generate
pnpm typecheck
pnpm db:migrate        # applies 20261201210000_add_pilot_tooling
pnpm db:seed           # arms the pilot (cap 5, verified suppliers, PDI > ₦500,000)
pnpm --filter @abuja/api test:unit   # pilot.test.ts
pnpm --filter @abuja/api test:e2e    # pilot-tooling.test.ts
pnpm build
```

## Rollback

Additive. To stop enforcing the controls, set `concurrentBookingCap` to `null`,
`requireVerifiedSupplier` to `false` and `pdiRequiredAboveMinor` to `null` — or
delete the `pilot_config` row, which is equivalent to "controls off". Dropping
`pilot_intervention`, then `pilot_debrief`, then `pilot_config` (and the
`DebriefParty` enum) removes the feature entirely; the booking path degrades to a
no-op because a missing config row disables every control.

## Known gaps

- Forced PDI only *flags* the requirement; raising the actual `PDIOrder` is still
  a manual operations step on the booking workspace.
- The scorecard's auditability and unapproved-release figures are proxies
  (above); the hard financial controls live in Workstream F.
- No scheduled digest — the scorecard is pull-based (open the console).

## Requires operator / legal / field validation

- The **cap**, the **PDI threshold** and the **verification checklist** are
  operational judgements; revisit them at every pilot review.
- Debrief questions and the review policy for `pdi_required` interventions need
  a human owner.
- Whether any pilot copy must avoid the word "escrow" remains a legal-review
  question (see [finance-hardening.md](finance-hardening.md)).
