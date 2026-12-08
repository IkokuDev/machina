# Ledger & Reconciliation Model

The **internal financial ledger** is a formal, balanced, append-only record of
the economic meaning of platform transactions. The **reconciliation console**
compares internal and external records and drives unmatched items to resolution.

> This is an internal operational ledger. It is **not** a bank ledger, a
> regulated escrow account, or a safeguarded client-money account, and it is not
> a bank settlement account.

The existing per-booking escrow view (`EscrowLedgerEntry`, `apps/api/src/lib/ledger.ts`)
is preserved unchanged. The internal ledger is an **additive second lens** over
the same events and is never a second source of truth for booking **state**.

## 1. Data model

`LedgerAccount` — the chart of accounts (unique `code`).
`LedgerTransaction` — one balanced journal transaction (`idempotencyKey` unique,
`externalReference` indexed).
`LedgerEntry` — the debit/credit legs of a transaction (foreign keys to account
`code` and `transactionId`; `RESTRICT` on the account so a used account cannot be
deleted).

Money is **integer minor units (kobo)** in `BigInt`, never floating point.

## 2. Chart of accounts

Seeded idempotently on first posting (`ensureLedgerAccounts`, unique on `code`).
Codes group by convention: `1xxx` clearing/assets, `2xxx` liabilities/payables,
`4xxx` revenue, `5xxx` costs, `9xxx` suspense.

| Code | Name | Category | Normal balance |
| --- | --- | --- | --- |
| `1100` | External settlement clearing | `EXTERNAL_SETTLEMENT_CLEARING` | DEBIT |
| `1000` | Customer funds recorded in workflow | `CUSTOMER_FUNDS_RECORDED` | CREDIT |
| `2000` | Supplier payable | `SUPPLIER_PAYABLE` | CREDIT |
| `2010` | Operator payable | `OPERATOR_PAYABLE` | CREDIT |
| `2020` | Lowbed payable | `LOWBED_PAYABLE` | CREDIT |
| `2030` | Technician payable | `TECHNICIAN_PAYABLE` | CREDIT |
| `2100` | Refund liability | `REFUND_LIABILITY` | CREDIT |
| `2200` | Chargeback reserve | `CHARGEBACK_RESERVE` | CREDIT |
| `2300` | Tax liability | `TAX_LIABILITY` | CREDIT |
| `4000` | Groundline revenue | `GROUNDLINE_REVENUE` | CREDIT |
| `5000` | Payment-provider fees | `PAYMENT_PROVIDER_FEES` | DEBIT |
| `9000` | Reconciliation suspense | `RECONCILIATION_SUSPENSE` | DEBIT |

Payees are modelled as payable accounts plus an owner reference on the entry
(`ownerType`/`ownerId`), not as one account per party.
`payableAccountForPayee(type)` maps `SUPPLIER`→`2000`, `OPERATOR`→`2010`,
`LOWBED`→`2020`, `TECHNICIAN`→`2030`.

## 3. Posting rules

Documented, balanced double-entry templates in
[`packages/shared/src/admin-controls.ts`](../packages/shared/src/admin-controls.ts)
(`POSTING_RULES`); unit tests assert every template balances.

| Transaction type | Debit | Credit | Auto-posted? |
| --- | --- | --- | --- |
| `PAYMENT_CONFIRMED` | `1100` settlement clearing | `1000` customer funds | **Yes** — on payment success |
| `GROUNDLINE_FEE` | `1000` customer funds | `4000` revenue | **Yes** — on payment success (when a platform fee exists) |
| `PAYOUT_COMPLETED` | `<payee_payable>` | `1100` settlement clearing | **Yes** — on payout release |
| `REFUND_COMPLETED` | `2100` refund liability | `1100` settlement clearing | **Yes** — on refund process |
| `PAYMENT_PROVIDER_FEE` | `5000` provider fees | `1000` customer funds | No — template only |
| `TAX_RECORDED` | `1000` customer funds | `2300` tax liability | No — template only |
| `CHARGEBACK_RECEIVED` | `2200` chargeback reserve | `1100` settlement clearing | No — template only |
| `MANUAL_CORRECTION` | `<debit_account>` | `<credit_account>` | Manual / approval execution |
| `REVERSAL` | mirror of original credit | mirror of original debit | On reversal |

Existing payment/payout/refund events are reused; the ledger does not create a
second booking state machine.

## 4. Idempotency & validation

`postLedgerTransaction` enforces:

- **≥ 2 legs**, at least one debit and one credit, **equal totals**
  (`isBalanced`).
- Every leg amount **positive**; all legs share **one currency**.
- **Idempotent** on `idempotencyKey` (unique) and on a `POSTED`
  `externalReference`: re-posting returns the original transaction
  (`idempotent: true`), so a replayed webhook or job cannot double-post.
- **Unknown or inactive account** → rejected (`badRequest`/`conflict`).
- **Reversal** mirrors a `POSTED` transaction; a non-`POSTED` transaction cannot
  be reversed (`conflict`). Entries are immutable — corrections are new
  reversing transactions.

Reconciled against the required invariants: no negative payout balance, no refund
above the refundable amount (enforced in the existing refund flow), no duplicate
external-reference posting, no payout for an invalid payout record, no one-sided
posting, no currency mismatch, no posting against a reversed transaction.

Manual adjustments (`POST /v1/admin/ledger/adjust`, `ledger:adjust`) require a
description and write a `ledger.adjusted` audit event.

## 5. Reconciliation

### 5.1 Record

`ReconciliationItem` (+ immutable `ReconciliationItemEvent` history). Fields:
`sourceType`, `externalReference`, `internalReference`, `bookingId`,
`paymentId`, `payoutId`, `refundId`, `amountMinor`, `currencyCode`,
`transactionDate`, `status`, `exceptionType`, `ageingBucket`, `assignedToUserId`,
`resolutionReason`, `resolvedById`, `resolvedAt`, `ledgerTransactionId`,
`importBatch`, `synthetic`, `rawMetadataJson`.

Source types: `INTERNAL_LEDGER`, `PAYMENT_PROVIDER`, `BANK_STATEMENT`,
`PAYOUT_PROVIDER`, `REFUND_PROVIDER`, `TAX_RECORD`.
Statuses: `UNMATCHED`, `MATCHED`, `PARTIAL`, `EXCEPTION`, `RESOLVED`, `WAIVED`.
Exception types: `AMOUNT_MISMATCH`, `MISSING_INTERNAL`, `MISSING_EXTERNAL`,
`DUPLICATE`, `CURRENCY_MISMATCH`, `AMBIGUOUS_MATCH`, `AGEING`, `MANUAL_REVIEW`.

Ageing buckets: `CURRENT`, `D1_3`, `D4_7`, `D8_30`, `D31_90`, `D90_PLUS`.

### 5.2 Matching rules (deterministic, explainable)

In order:

1. **Exact external provider reference** — unique match only.
2. **Exact internal reference** (payment/payout/refund).
3. **Booking id + amount + currency**.
4. **Amount + currency + date window** — a **review suggestion only**, never an
   automatic final match (`dateWindowDays` default 3).

An ambiguous rule (more than one candidate) escalates to `EXCEPTION`
(`AMBIGUOUS_MATCH`) rather than guessing. Every automatic match records its
explanation.

### 5.3 Import

`POST /v1/admin/reconciliation/import` accepts explicit `records` or
`mode: "synthetic"` (built-in fixtures labelled `SYNTH-*`, stored with
`synthetic: true`). No provider credentials are used.

### 5.4 Dashboard & controls

**`/ops/finance/reconciliation`** (+ a focused `/ops/finance/exceptions`) over
`GET /v1/admin/reconciliation`:

- Totals by status, unmatched amount by currency, exception ageing, items
  assigned to me, high-value exceptions (`RECONCILIATION_HIGH_VALUE_MINOR`),
  source breakdown, recent resolutions, suspense balance, last import timestamp.
- Filters, pagination, sorting, assignment, internal notes, match-suggestion
  review, **resolve with mandatory reason**, **waive with elevated permission and
  mandatory reason**, full history (`ResponsiveLedgerTable`).

An item is never deleted on resolution — its full history is preserved. A manual
adjustment requires permission, a reason, before/after amounts, a linked ledger
transaction, and an audit event.

## 6. Known limitations

- **Best-effort automatic posting.** The existing payment/payout/refund flows post
  through `safePostLedger`, which logs a posting error loudly rather than failing
  the customer-facing operation. Posting is still fully idempotent, so the ledger
  can be back-filled / retried safely, but a posting failure is not surfaced as a
  request error. See `docs/admin-controls-ledger-hardening.md` follow-ups.
- **Not every rule auto-posts.** `PAYMENT_PROVIDER_FEE`, `TAX_RECORDED` and
  `CHARGEBACK_RECEIVED` are documented templates; wiring them to live provider
  events is a production follow-up.
- **No scheduled reconciliation/alert runs.** Import, matching and alert
  evaluation are on demand via routes (the existing `reconcile.ledger` job covers
  the escrow-vs-records check, not the new `ReconciliationItem` pipeline).
- **Append-only is application-level.** There is no database-level revoke of
  UPDATE/DELETE on ledger/audit tables yet.
