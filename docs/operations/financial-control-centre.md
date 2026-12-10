# Financial Control Centre

Audit-remediation Phase A. The platform's commercial and financial control layer:
a **configurable pricing engine**, **immutable pricing snapshots**, a
**booking-level profitability engine**, **cost allocation**, and an **admin
financial control centre** over revenue, costs, liabilities, settlement,
reconciliation, refunds and cash flow.

This document is the operating guide. It states plainly what is a configured
assumption, what is an estimate, and what is real money — and it is explicit that
the internal ledger is **not** a regulated escrow or safeguarded client-money
account.

## Definitions (read this first)

| Term | Meaning |
| --- | --- |
| **Gross booking value (GMV)** | Everything the customer pays for the booking, before platform revenue is separated out |
| **Platform revenue** | Commission, customer convenience fee, operator service charge, PDI, mobilisation and mining-premium *earned by Groundline* |
| **Held funds** | Money collected for a supplier/operator/lowbed/technician. **Never revenue.** A payable until settled |
| **Direct cost** | A payout or cost attributable to one booking (supplier/operator/lowbed/technician payout, gateway fee, insurance, breakdown reserve, refund exposure) |
| **Contribution** | `platform revenue − direct cost` for a booking |
| **Contribution margin** | Contribution ÷ platform revenue, in basis points |
| **Operating profit** | Contribution less platform overheads (not modelled per booking) |
| **Forecast cash movement** | An explicitly-labelled *estimate* of future collections/payouts — never "cash available" |

A metric the API returns is tagged with its nature: `ACTUAL`, `ESTIMATE`,
`LIABILITY` (money held for a provider) or `HELD` (customer funds held). The
guidance is absolute: **do not call held customer or supplier funds working
capital available to Groundline.**

## The pricing engine

Server-side only. Commission percentages and fees are **never** hardcoded in the
frontend, in seed-only logic, or in an individual booking route.

- Pure calculation core: [finance.ts](file:///home/Sarugami/Documents/ProjectX/packages/shared/src/finance.ts)
  (`selectPricingRule`, `computeFeeSchedule`, `validatePricingRule`).
- Policy record: `pricing_rule`. Rules are created `DRAFT`, submitted
  (`PENDING_APPROVAL`), approved (`ACTIVE`), and retired (`RETIRED`) — never
  deleted, so historical snapshots still resolve.

### Fee components (each computed independently)

Customer convenience fee · supplier commission · operator service charge · PDI
charge · mobilisation charge · mining premium · minimum platform fee · maximum
platform fee.

### Fee bases (the amount each component is charged on)

`MACHINE_RENTAL_TOTAL`, `FULFILMENT_TOTAL`, `SERVICE_SUBTOTAL`,
`SUPPLIER_PAYOUT_BASE`, `OPERATOR_PAYOUT_BASE`, `MOBILISATION_TOTAL`,
`PDI_TOTAL`, `MINING_PREMIUM_BASE`. Every rule records its base, which is what
**prevents accidental double charging** — a reviewer can see exactly what each
percentage was applied to.

### Pricing bases

`HOURLY`, `DAILY`, `PER_SHIFT`, `WEEKLY`, `PROJECT`, `STANDBY`,
`OUTPUT_LINKED`. Mining bases are never forced onto construction bookings.

The engine validates currency, quantity, unit, rate, tax treatment, effective
date, vertical and customer/supplier eligibility, min/max fee limits and
rounding. Money is integer minor units (kobo) in `BigInt`; percentages are
applied half-up. **The API is authoritative** — the frontend may display pricing
but never decides it.

## Immutable pricing snapshots

Every quote/booking priced by the engine stores a `pricing_snapshot` (with
`pricing_snapshot_fee` legs) capturing: rule IDs used, fee names and bases,
percentages/fixed amounts, quantities and units, currency, tax assumptions,
calculated amounts, supplier payout assumptions, effective date, calculation
version, created timestamp and actor/source.

- A later pricing-rule change affects **only new calculations**.
- An approved booking retains its original snapshot.
- A quote revision produces a **new** snapshot/version — the previous approved
  amount is never overwritten.
- A cancelled or refunded booking retains its original financial history.

## Booking profitability

```
contribution = platform revenue − direct cost
```

The engine identifies each revenue component (customer fee, supplier commission,
operator service fee, PDI revenue, mobilisation revenue, mining premium) and each
direct cost (supplier/operator/lowbed payout, PDI technician cost, payment
gateway cost, notification/operational cost, insurance, breakdown reserve, refund
exposure, other) separately.

Status values: `CALCULATED`, `INCOMPLETE_INPUTS`, `BELOW_THRESHOLD`,
`APPROVED_EXCEPTION`, `RECALCULATED`.

- If an expected cost is unavailable, the result is `INCOMPLETE_INPUTS` and names
  the missing input. **Unknown cost is never silently treated as zero.**
- The minimum contribution-margin threshold is configurable
  (`DEFAULT_MIN_CONTRIBUTION_MARGIN_BP = 1500` = 15%). A booking below it is
  flagged and requires an authorised manager decision (reviewer, reason, old
  margin, new margin, decision recorded). The safe first release **warns and
  requires an admin decision** rather than silently blocking existing
  construction bookings.
- `INCOMPLETE_INPUTS` takes precedence over `BELOW_THRESHOLD`.

## Cost categories & states

Categories: `SUPPLIER_PAYOUT`, `OPERATOR_PAYOUT`, `LOWBED_PAYOUT`, `PDI_COST`,
`PAYMENT_PROVIDER_FEE`, `INSURANCE`, `BREAKDOWN_RESERVE`, `REFUND_EXPOSURE`,
`FUEL`, `ACCOMMODATION_TRANSPORT`, `MOBILISATION`, `CUSTOMER_SERVICE_INCIDENT`,
`OTHER_DIRECT_COST`.

A `cost_allocation` links to booking, quote/version, supplier, machine, operator,
lowbed provider, PDI technician, project, vertical, accounting period, currency,
tax treatment and provider reference. States distinguish
**Estimated → Approved → Invoiced → Paid → Reconciled**, plus **Disputed**.

## Admin financial control centre

Navigation: **Command centre → Control centre** (permission `financial:read`),
plus Profitability, Pricing rules, Payables and Finance reports.

| Page | Route | Purpose |
| --- | --- | --- |
| Control centre | `/ops/finance/control-centre` | Financial overview + funds-custody status + cash-flow forecast |
| Profitability | `/ops/finance/profitability` | Filterable booking profitability + immutable-snapshot detail |
| Pricing rules | `/ops/finance/pricing-rules` | Create/submit/approve/retire effective-dated rules (maker-checker) |
| Payables | `/ops/finance/payables` | Provider liabilities, refund liabilities, tax liabilities |
| Finance reports | `/ops/finance/reports` | Contribution by vertical/category/customer org/city/status/currency |

Every value shows its **currency** and **reporting period**; metrics also carry
their definition, freshness and actual/estimated/liability/held label. Empty
states state that no records are available — there are no decorative charts with
invented data.

### Payables

Separate balances for machine suppliers, operators, lowbed providers, PDI
technicians, refund liabilities, chargeback reserves, tax liabilities and
reconciliation suspense. **Appearing in this table does not release money** — the
existing payout approval and dual-control flow remains authoritative.

### Settlement & reconciliation

Statuses: `UNMATCHED`, `PARTIALLY_MATCHED`, `MATCHED`, `OVERPAID`, `UNDERPAID`,
`REVERSED`, `CHARGEBACK`, `FAILED_SETTLEMENT`, `DISPUTED`, `RESOLVED`. Each item
carries internal reference, provider reference, expected/received amount,
difference, gateway fees, settlement date, age, assigned owner and resolution
note. If real bank-statement ingestion is not implemented, a manually entered
reference is a **manual adjustment**, not an independently verified settlement.

### Refunds, disputes & chargebacks

Financial impact of full/partial refund, cancellation fee, no-show, failed
mobilisation, breakdown credit, dispute, gateway reversal and chargeback. A
reason and evidence reference are required. The original quote, snapshot, payment
and payout history are preserved. **Damage/incident reports never auto-charge** —
the dispute and approval process must be followed.

### Cash-flow forecast

Labelled `ESTIMATE` with a confidence status: expected collections, gateway
settlement, supplier/operator/lowbed/technician payouts, refunds, tax and
operating expenses, and the expected cash gap. It distinguishes cash collected,
funds held for others, funds eligible for settlement, platform revenue and
forecast cash movement.

## Ledger safeguards

The existing double-entry ledger is extended, not replaced. It distinguishes
customer funds held, supplier/operator/lowbed/technician payables, Groundline
revenue, payment-provider fees, refund liabilities, chargeback reserves, tax
liabilities and reconciliation suspense. Every transaction must balance — an
unbalanced journal or allocation is rejected. Money held for a supplier is never
recognised as Groundline revenue.

## Tax & legal boundaries

Tax fields (`tax_configuration`) are **configurable, effective-dated, auditable
and clearly labelled as configured assumptions** — not legal or tax advice. No
Nigerian tax rate is hard-coded as permanent truth. Professional review and an
approved tax configuration are required before live use.

Funds custody (`funds_custody_policy`) records the declared arrangement with one
of: `PAYMENT_PENDING`, `GATEWAY_HELD`, `SAFEGUARDED_BY_PARTNER`,
`ELIGIBLE_FOR_SETTLEMENT`, `DISPUTE_HOLD`, `SETTLED`. The internal ledger is not a
regulated escrow. Operations/finance must configure the actual partner and
settlement terms before live money is used. Settlement schedules
(`settlement_schedule_rule`) are configurable — not hard-coded T+1.

## Operating controls (Phase B)

- **Resource requirements** (`booking_resource_requirement`): Required / Optional /
  Customer-provided / Not applicable for machine, operator, lowbed, PDI
  technician, safety officer, fuel. Reservation conflicts are checked
  server-side in a transaction; operator conflicts are **hard constraints**.
- **Machine lifecycle** (`machine_lifecycle_event`): Pending verification /
  inspection / Available / Reserved / Dispatched / Deployed / Maintenance
  required / Under repair / Damaged / Suspended / Retired. Booking a machine
  under maintenance/damaged/suspended/unverified/retired or with an overlapping
  reservation is refused. `authorityToRentRef`, `hourMeterReading`,
  `insuranceExpiresAt` and `ownershipVerifiedAt` are captured on the machine.
- **Damage assessments** (`damage_assessment`) and **incidents**
  (`breakdown_incident`) with severity, responsible party, evidence, cost
  estimate and insurance claim. Neither auto-charges.
- **PDI lifecycle**: `PdiEventType` (initial supplier verification, pre-dispatch,
  on-site handover, return inspection) with evidence hash, GPS, acknowledgement.
- **Mining compliance** (`mining_compliance_record`): org verification, licence
  document capture + review status, site assessment, safety plan, insurance
  expiry, equipment suitability, production verification, fuel record, incident,
  contract variation. Groundline **records** document status; it does **not**
  grant mineral rights, validate legal title, or approve mining operations.

## Permissions

Central permissions gate the API (never just the frontend): `financial:read`,
`profitability:read`, `pricing:read`, `pricing:manage`, `pricing:approve`,
`payables:read`, `cost:manage`, `settlement:manage`, `reconciliation:view`,
`refund:initiate`, `refund:approve`, `payout:initiate`, `payout:approve`,
`tax:manage`, `funds:custody:manage`, `dispute:read`, `audit:read` (plus
`machine:*`, `booking:*`, `mining:*`, `observability:read`).

All `/v1/admin/*` routes are gated on **platform** permissions, so an
organisation role can never satisfy a platform finance route. Every sensitive
action writes an audit event (user, role, context, action, resource, before/after,
reason, timestamp, correlation id, provider reference, success/failure).
Maker-checker applies to pricing changes, payout release, refunds, manual ledger
adjustments, tax-rule changes, supplier payment holds and material booking
financial overrides — **the initiator can never approve their own action**.
Organisation finance users see only their organisation's economics, and never
supplier-sensitive commission terms or internal margin unless the commercial
policy explicitly permits it.

## API surface

| Method | Path | Permission |
| --- | --- | --- |
| `GET` | `/v1/admin/finance/overview` | `financial:read` |
| `GET` | `/v1/admin/finance/revenue` | `financial:read` |
| `GET` | `/v1/admin/finance/bookings` | `profitability:read` |
| `GET` | `/v1/admin/finance/bookings/:id/profitability` | `profitability:read` |
| `POST` | `/v1/admin/finance/bookings/:id/profitability/recalculate` | `profitability:read` |
| `POST` | `/v1/admin/finance/bookings/:id/profitability/exception` | `financial:read` |
| `GET`/`POST` | `/v1/admin/finance/costs` | `cost:manage` |
| `POST` | `/v1/admin/finance/costs/:id/approve` | `cost:manage` |
| `GET` | `/v1/admin/finance/payables` | `payables:read` |
| `GET` | `/v1/admin/finance/settlements` | `settlement:manage` |
| `GET` | `/v1/admin/finance/reconciliation` | `reconciliation:view` |
| `GET` | `/v1/admin/finance/refunds` | `refund:initiate` |
| `GET` | `/v1/admin/finance/disputes` | `dispute:read` |
| `GET` | `/v1/admin/finance/cashflow` | `financial:read` |
| `GET` | `/v1/admin/finance/reports` | `profitability:read` |
| `GET` | `/v1/admin/finance/tax-configurations` | `tax:manage` |
| `GET`/`POST` | `/v1/admin/finance/settlement-schedules` | `settlement:manage` |
| `GET`/`PUT` | `/v1/admin/finance/funds-custody` | `financial:read` / `funds:custody:manage` |
| `GET`/`POST` | `/v1/admin/pricing-rules` | `pricing:read` / `pricing:manage` |
| `POST` | `/v1/admin/pricing-rules/:id/submit` | `pricing:manage` |
| `POST` | `/v1/admin/pricing-rules/:id/approve` | `pricing:approve` |
| `POST` | `/v1/admin/pricing-rules/:id/retire` | `pricing:approve` |

Operating routes: `/v1/admin/machines/:id/lifecycle` (`machine:read`),
`/v1/admin/machines/:id/status` (`machine:manage`),
`/v1/admin/operations/machines-advertised-but-blocked` (`observability:read`),
`/v1/admin/bookings/:id/resources` and `.../resource-conflicts` (`booking:read`/`manage`),
`/v1/admin/mining/compliance*` (`mining:read`/`manage`/`approve`),
`/v1/admin/damage-assessments` (`machine:read`).

## Database

Migration `20261210035844_add_financial_control_centre` — purely additive. New
tables: `pricing_rule`, `pricing_snapshot`, `pricing_snapshot_fee`,
`cost_allocation`, `booking_profitability`, `tax_configuration`,
`settlement_schedule_rule`, `machine_lifecycle_event`, `damage_assessment`,
`booking_resource_requirement`, `mining_compliance_record`, `funds_custody_policy`.
Additive columns: `breakdown_incident` (cost/machine/site/notification), `machine`
(authority/hour-meter/insurance/ownership), `mining_production_record`
(verification), `payment_intent.custodyStatus`, `payout` (retry/hold/failure),
`pdi_order` (eventType/evidence/GPS/acknowledgement). Backfill is not required —
existing rows read as their defaults.

## Testing

```bash
pnpm db:migrate:status          # expect: Database schema is up to date!
pnpm --filter @abuja/api test:unit    # includes finance unit tests
pnpm --filter @abuja/api test:e2e     # includes finance + finance-controls e2e
pnpm verify                     # generate → validate → typecheck → unit+e2e → build → bundle
pnpm smoke                      # 5 probes against a running API (default :4000)
pnpm --filter @abuja/web build  # builds the control-centre pages
```

Coverage: pricing (effective-dated rules, vertical/category applicability,
min/max, multiple bases, fixed/percentage, rounding, currency, snapshot
immutability, no double charge); profitability (revenue/cost components, held
funds not revenue, missing inputs, threshold); ledger/reconciliation (balanced
entries, duplicate webhook, reversal, partial refund, chargeback, retry,
unmatched settlement, supplier liability, org isolation); booking/resource
(required vs optional, overlap, operator conflict, expiry, cancellation release).

## Presentation limitations & production requirements

Presentation mode uses synthetic demonstration data and disables external object
storage and real KYC uploads. It does **not** require a production-only provider.

Production requires **professional review and approved providers**, none of which
this code provides: the legal payment-custody / regulated-escrow arrangement, the
payment & payout provider, the tax treatment and approved tax configuration,
insurance, security controls, the reconciliation process and operational
procedures. Tests passing does **not** make the platform ready for real
transactions.

## Deferred (not built here)

Regulated escrow custody · mineral-rights approval · automated licence
authenticity verification · full telemetry/IoT · automated credit scoring ·
ML demand forecasting · full WAF · enterprise SSO/SCIM/domain discovery · real
bank-statement ingestion · automatic tax filing · automatic insurance claims
settlement. These are labelled as deferred, not simulated.
