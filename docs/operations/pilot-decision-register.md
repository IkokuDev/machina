# Pilot Decision Register (P0)

> Date opened: **2026-12-02** · Owner of the register: **Product / Business Owner**
> Governing brief: *Controlled Pilot Launch and Commercial Validation* §3.

These are **human decisions**, not engineering defaults. The engineering work is
already faithful to them; the purpose of this register is to record the
*approved* value, its owner, its effective date, and the evidence, then move that
value into **configuration** so it is not buried in a code default.

Rules of use:

- Each row must be **approved** (owner + date) before live money or live
  operations. `Status` starts `OPEN`.
- When approved, the value goes into the environment instance / `pilot_config` /
  `policy_set` rows (with an effective date), **not** a hard-coded default.
- If a value is later changed, add a dated note — do not overwrite history.

Status legend: `OPEN` · `APPROVED` · `BLOCKER` (must be resolved before the pilot).

| ID | Decision | Suggested owner | Due | Status | Where it is enforced today |
| --- | --- | --- | --- | --- | --- |
| DR-01 | Payment provider + real-money flow; confirm the pilot runs `APP_ENV=production` so mock/console/local are refused at boot | Tech Lead + Finance | — | **OPEN** | `PAYMENTS_PROVIDER`, `env.ts` production guard rails |
| DR-02 | Legal wording: "payment held pending fulfilment" vs "escrow" (and all customer-facing copy) | Legal counsel | — | **OPEN** | notification templates + web copy (code) |
| DR-03 | Payment & contracting structure (who is merchant of record; split/settlement model) | Legal + Finance | — | **OPEN** | `docs/operations/finance-hardening.md` |
| DR-04 | Customer terms and supplier terms (publication + versioning) | Legal | — | **OPEN** | (no artefact yet — **gap**) |
| DR-05 | Refund / cancellation / standby / breakdown / dispute rules | Operations + Finance | — | **OPEN** | `policy_set` + booking/dispute services |
| DR-06 | Finance approval threshold — does **₦500,000** remain appropriate? | Finance Admin | — | **OPEN** | `FINANCE_APPROVAL_THRESHOLD_MINOR` (default `50_000_000`) |
| DR-07 | Over/under-payment tolerance (minor units) | Finance Admin | — | **OPEN** | `PAYMENT_AMOUNT_TOLERANCE_MINOR` (default `0`) |
| DR-08 | Does mobilisation distance affect customer price **and** supplier payout? | Finance + Operations | — | **OPEN** | pricing engine lowbed line + `lowbedPayoutMinor` |
| DR-09 | Trusted load-balancer CIDR set for `TRUST_PROXY` | Tech Lead / Ops | — | **BLOCKER** | `TRUST_PROXY` (default `true` — must be pinned) |
| DR-10 | Backup retention window + restore-test schedule | Ops + Tech Lead | — | **OPEN** | `docs/operations/backup-and-restore.md`, `backup-restore-drill.sh` |
| DR-11 | Alert sink + named on-call owner + escalation rota | Ops Lead | — | **BLOCKER** | `ALERT_WEBHOOK_URL` / `ALERT_WEBHOOK_SECRET`, `observability.md` |
| DR-12 | Required supplier & machine verification checklist | Compliance Admin | — | **OPEN** | compliance workstation + supplier `VERIFIED` gate |
| DR-13 | PDI pass/fail standards + evidence requirements | Operations + Field | — | **OPEN** | `PDIOrder` checklist template |
| DR-14 | Abuja service-area centroids + radii (field-verified) | Field Ops | — | **OPEN** | seed `service_area.latitude/longitude/radiusKm` |
| DR-15 | SMS aggregator + signed callback payload (field names, signing scheme) | Ops + Tech Lead | — | **OPEN** | `SMS_WEBHOOK_SECRET`; SMS grammar in `lib/offline/sms.ts` |
| DR-16 | Initial pilot supplier allowlist | Operations | — | **OPEN** | `pilot_config.requireVerifiedSupplier` + supplier status |
| DR-17 | Initial booking cap + concurrent-booking limit | Operations | — | **OPEN** | `pilot_config.concurrentBookingCap` (seed default `5`) |

## Effective-configuration targets

When approved, each value should be stored as a dated configuration record so the
system can explain *which rules were in force for a given booking*:

| Layer | Holds | Used for |
| --- | --- | --- |
| Environment instance (secret store) | `PAYMENTS_PROVIDER`, `TRUST_PROXY`, thresholds, `SMS_WEBHOOK_SECRET`, alert sink | process-wide posture |
| `pilot_config` (DB row, effective-dated) | concurrent cap, supplier-verification requirement, PDI threshold | pilot controls |
| `policy_set` / `policy_rule` (DB rows, versioned) | fee %, commissions, floors, deposit %, cancellation/refund policy | pricing & policy per city |
| `service_area` (DB rows) | centroids, radii, distance zones | geospatial membership + zone pricing |

## Sign-off

| Decision | Approver | Date | Approved value | Evidence ref |
| --- | --- | --- | --- | --- |
| DR-01 … DR-17 | | | | |
