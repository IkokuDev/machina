# Bank Demo Script — Hardened Admin & Finance Controls

A guided walkthrough that shows the maker-checker, audit, PII, ledger and
reconciliation controls working end-to-end with **synthetic** data, and states
clearly what is and is not production-ready.

Setup: follow
[operations/local-presentation-runbook.md](./operations/local-presentation-runbook.md)
(`pnpm db:start && pnpm db:migrate && pnpm db:seed`, then `pnpm dev:api`,
`pnpm dev:web`). Presentation Mode is on; OTP codes are echoed in the dev login
response (`OTP_DEV_ECHO`).

Demo accounts:

| User | Phone | Role | Use |
| --- | --- | --- | --- |
| Admin A | `+2348000000001` | `SUPER_ADMIN` | Initiates actions |
| Admin B | `+2348000000012` | `FINANCE_ADMIN` | Second approver |
| Customer | `+2348000000002` | `CUSTOMER` | Places the order |
| Supplier | `+2348000000003` | `MACHINE_OWNER` | Fulfils |

> Two **different** admins are required: the system refuses self-approval, so the
> same account cannot both raise and decide a request. This is the point of the
> demo.

---

## 1. Customer order flow

1. Sign in as the **Customer** and build an order (machine → operator →
   inspection → delivery). Create the quote and booking.
2. Show the booking in **`/bookings`** and pay the deposit (synthetic provider).
3. Confirm the payment intent settles and the booking advances.

## 2. Operations view

1. Sign in as **Admin A**. Open **`/ops`** (command centre).
2. Point out the new **Admin controls** card: pending approvals, ageing,
   payouts/refunds awaiting approval, PII access events, unmatched reconciliation,
   suspicious alerts, suspense balance, failed provider events.
3. Open **`/ops/operations`** to show PDI and dispatch are unchanged.

## 3. Pending approval queue

1. Open **`/ops/approvals`**.
2. If empty, initiate a payout release as Admin A on the finance workstation
   (**`/ops/finance`**) — the release is refused with `409` until approved and a
   request appears in the queue.
3. Show columns: action type, resource, initiator, requested time, **age**, risk,
   status, reason.

## 4. Maker-checker rejection of self-approval

1. Still as **Admin A**, open the request and click **Approve**.
2. The server rejects it (self-approval) and records
   `approval.self_approval_blocked` (DENIED). The UI shows the refusal — it never
   claims success.

## 5. Second-user approval

1. Sign out; sign in as **Admin B** (`FINANCE_ADMIN`).
2. Open **`/ops/approvals`**, open the same request, review the **before/after**
   values, then **Approve**.
3. The approval executes the side effect **exactly once**; the request moves to
   `APPROVED` and shows the provider reference (a simulated one in Presentation
   Mode).

## 6. Audit record with before/after data

1. Open **`/ops/audit`**.
2. Filter by the action (e.g. `approval.initiated`, `approval.approved`,
   `approval.executed`) or by the resource/booking.
3. Open a record to see the actor, outcome, reason, and redacted before/after
   snapshots. Note the banner: records are **append-only**.
4. (Optional) Click **Export (audited)** — the export writes its own
   `audit.exported` event.

## 7. Masked PII and privileged reveal

1. On **`/ops/audit`** (or a KYC/approval detail), show PII is **masked by
   default** (e.g. `+234•••••5678`, `a•••••••@example.com`).
2. As **Admin B** (holds `pii:reveal`), click **Reveal**, enter a reason, and see
   the full value with a note that the access is logged.
3. Show the resulting **`pii.revealed`** audit event.
4. (Optional) As a non-privileged user, show the reveal/download action is
   refused (403) — and that calling the API directly is also refused.

## 8. Ledger view

1. Open **`/ops/finance/ledger`**.
2. Show the **disclaimer** at the top:
   *"Groundline's internal ledger and workflow records do not constitute a
   regulated escrow, safeguarded client-money account, or bank settlement
   account."*
3. Show the **chart of accounts** with balances, and the **transactions** list
   with their debit/credit legs (e.g. the `PAYMENT_CONFIRMED`, `GROUNDLINE_FEE`,
   `PAYOUT_COMPLETED` postings from the flow above).
4. Show the **posting rules** catalogue.

## 9. Unmatched reconciliation item

1. Open **`/ops/finance/reconciliation`**.
2. In the **Import** card choose a source (e.g. `PAYMENT_PROVIDER`) and
   **synthetic** mode; import.
3. Show matched vs unmatched/exception items, the match **explanation** (which
   rule matched, or why it is ambiguous), ageing buckets, and the dashboard
   totals (unmatched by currency, high-value exceptions, suspense).

## 10. Exception resolution

1. Open an `EXCEPTION` item, **Assign** it, add a **note**.
2. **Resolve** it with a mandatory reason (optionally linking a ledger
   transaction). Show the item is retained with its full **history** — it is not
   deleted on resolution.
3. (Optional) Show **Waive** requires an elevated permission and a reason.

## 11. Explicit disclaimer

Close on the reinforced caveats:

- The internal ledger and approval workflow **do not** constitute a regulated
  escrow, safeguarded client-money account, or bank settlement account.
- Presentation Mode data is **synthetic** and labelled as such.
- **Code-ready / demo-ready** items: approvals, audit, PII controls, ledger,
  reconciliation — implemented and covered by unit + HTTP integration tests.
- **Not production-ready** in this phase: real authentication/session hardening,
  AWS/S3 object storage, live KYC, live payment/settlement providers, scheduled
  approval-expiry and alert jobs, and database-level append-only enforcement.

See [admin-controls-ledger-hardening.md](./admin-controls-ledger-hardening.md)
§8 for the full production follow-up list.
