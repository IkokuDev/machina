# Booking-Level Unit Economics

Brief §5. A per-booking **contribution-margin report** that separates GMV,
platform revenue, the supply-side fulfilment cost, the platform's own variable
operating cost, contribution profit, fixed overhead and net operating P&L — and
that never presents gross platform take as profit.

## The rule that drives everything

**Gross platform take is not profit.** The report therefore keeps the following
seven figures on separate lines. Collapsing them (in particular, calling the
take "profit") is the failure mode this report exists to prevent.

| Line | Field | Formula | Meaning |
| --- | --- | --- | --- |
| GMV | `gmvMinor` | booking `customerTotalMinor` | What the customer was charged, including the convenience fee. Context only — **not** platform income. |
| Platform revenue | `platformRevenueMinor` | booking `platformFeeMinor` | **Gross take**: customer convenience fee + supplier commission + operator service fee. **Not profit.** |
| Variable fulfilment cost | `variableFulfilmentCostMinor` | Σ supply-side payouts (supplier + operator + lowbed + technician) | Paid to the supply side out of escrow to deliver the booking. A pass-through settlement, **not** a platform expense. |
| Variable operating cost | `variableOperatingCostMinor` | payment processing (see assumptions) | The platform's own variable cost attributable to the booking. |
| Contribution profit | `contributionProfitMinor` | `platformRevenueMinor − variableOperatingCostMinor` | The take less the platform's own variable operating cost. A contribution, not net profit. |
| Fixed overhead | `fixedOverheadMinor` | allocated share of the window total | Fixed overhead spread evenly across the filtered bookings. Off by default. |
| Net operating P&L | `netOperatingPnlMinor` | `contributionProfitMinor − fixedOverheadMinor` | Only this line is a P&L figure, and only after fixed overhead. |

The supply-side fulfilment cost is deliberately **not** deducted from the take:
in a marketplace the supplier's share was never platform revenue. It is reported
so the cost of delivery is visible alongside the take, but it does not move the
contribution line. (The scheduled pilot digest takes the same stance and points
here — see [pilot-runbook.md](file:///home/Sarugami/Documents/ProjectX/docs/operations/pilot-runbook.md).)

## Data sources

Every figure is derived from rows that can be re-read — nothing is cached or
estimated:

- GMV and platform revenue come from the booking's **frozen pricing snapshot**
  (`pricingSnapshotJson`) via the stored `customerTotalMinor` / `platformFeeMinor`
  columns, so a row can be explained long after pricing rules change.
- Fulfilment cost comes from the booking's `payout` rows, counting the
  committed obligations (`PENDING`, `APPROVED`, `PAID`) and excluding
  `FAILED`/`CANCELLED`.
- Refunds (`PAID`) are reported per row as supporting detail (`refundMinor`);
  they do not feed the contribution cascade.

## Assumptions

Named, auditable, and shipped with every response under `assumptions`. They are
**modelling parameters**, not measured values, and must be confirmed against the
signed provider contract before being used for pricing decisions
(`UNIT_ECONOMICS_ASSUMPTIONS` in
[reporting/service.ts](file:///home/Sarugami/Documents/ProjectX/apps/api/src/modules/reporting/service.ts)).

| Assumption | Default | Meaning |
| --- | --- | --- |
| `paymentProcessingPct` | `1.5` | Payment processing, percentage of the customer charge |
| `paymentProcessingFixedMinor` | `10000` | Payment processing, fixed fee per settled payment (kobo) |
| `paymentProcessingCapMinor` | `200000` | Cap on the combined processing fee per payment (kobo) |

## API surface

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/v1/reports/unit-economics` | `report:read` **and** platform staff | Per-booking report + window totals |

Query parameters (all optional):

- `from` / `to` — ISO bounds on the booking's `createdAt`
- `status` — restrict to one booking status (default: every revenue-bearing status)
- `cityId` — restrict to a city
- `supplierProfileId` — restrict to a supplier's machines
- `fixedOverheadMinor` — fixed overhead for the window (kobo), allocated evenly
- `limit` — row cap (default 200, max 1000)
- `format=csv` — return the item rows as CSV instead of JSON

The response carries `note` and `definitions` so a reader can always see what
each line means and that gross take is not profit.

## Access control

Visible to `SUPER_ADMIN` (and any platform-staff role holding `report:read`).
Gated by `platformStaffOnly` on top of `report:read`, because the report exposes
platform margins: a **tenant** company-admin holds `report:read` but is refused.

## Testing

`apps/api/test/e2e/unit-economics.test.ts` drives a real booking through quote →
hold → booking → confirmation → payment and asserts that:

- the row reconciles (`gmvMinor`/`platformRevenueMinor`/`variableFulfilmentCostMinor`
  match the booking and payout rows);
- `contributionProfitMinor = platformRevenueMinor − variableOperatingCostMinor`
  and `netOperatingPnlMinor = contributionProfitMinor − fixedOverheadMinor`;
- gross take is **not** equal to contribution profit, and the note states plainly
  that take is not profit;
- the status / supplier filters apply and fixed overhead is allocated;
- CSV export works and a customer is refused.

## Gaps (tracked)

- Payment processing is a named assumption; the provider's actual settled fees
  are not yet ingested per payment.
- Messaging cost is not yet attributable per booking (it is instrumented
  window-wide in the pilot digest only).
- Fixed overhead is an operator-supplied figure, not a ledger account.
