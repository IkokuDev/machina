# Agreement Register — Abuja Heavy Machinery & Mobilisation Platform

> **STATUS: DRAFT TEMPLATES — NOT FOR EXECUTION.**
> These documents are first drafts generated from a codebase + operations audit.
> They are **not legal advice**. Clause references to Nigerian statutes are
> indicative only and **must be reviewed and finalised by qualified Nigerian
> counsel** before any party signs. See *Drafting notes* and *Open items* below.

- **Platform (as operator):** `[PLATFORM LEGAL ENTITY NAME]` (RC No. `[●]`), of
  `[registered address]`, trading as **"Abuja Machinery"** ("**Platform**", "we").
- **Governing law:** Federal Republic of Nigeria. **Venue:** Abuja, FCT.
- **Currency:** Nigerian Naira (₦), stored and settled in kobo.
- **Audit date:** 2026-12-03.

---

## 1. Why these documents exist

The Master Blueprint positions the product as an **orchestration and trust
layer**: the Platform coordinates availability, verification, inspection,
mobilisation and escrowed payment, but **does not own the machines, does not
employ the operators, and is not a party to the hire contract**. That posture is
repeated in the in-product [PlatformDisclaimer](file:///home/Sarugami/Documents/ProjectX/apps/web/src/components/PlatformDisclaimer.tsx).

The platform cannot run a live pilot on that posture without paper behind it.
Today there is **no artefact** for customer or supplier terms — this is recorded
as an open gap in **DR-04** of the [Pilot Decision Register](file:///home/Sarugami/Documents/ProjectX/docs/operations/pilot-decision-register.md).
This register and the drafts beside it are that artefact.

## 2. Documents in this set

| # | Document | Counterparty | Role code(s) | Purpose |
| --- | --- | --- | --- | --- |
| [00](file:///home/Sarugami/Documents/ProjectX/legal/agreement-register.md) | Agreement Register (this file) | — | — | Index, drafting notes, open items |
| [01](file:///home/Sarugami/Documents/ProjectX/legal/customer-terms-of-service.md) | Customer Terms of Service & Booking Agreement | Customer / Contractor | `CUSTOMER`, `COMPANY_ADMIN` | Governs browsing, quoting, booking, payment, field conduct, disputes |
| [02](file:///home/Sarugami/Documents/ProjectX/legal/supplier-agreement.md) | Supplier (Machine Owner / Supply Partner) Agreement | Machine owner / supplier entity | `MACHINE_OWNER` | Listing, verification, commission, payout, asset-care, liability |
| [03](file:///home/Sarugami/Documents/ProjectX/legal/operator-agreement.md) | Operator Engagement Agreement | Equipment operator | `OPERATOR` | Independent-contractor engagement, credentials, conduct, standby/breakdown |
| [04](file:///home/Sarugami/Documents/ProjectX/legal/lowbed-mobilisation-agreement.md) | Lowbed / Mobilisation Transport Agreement | Heavy haulage provider | `LOWBED_PROVIDER` | Transport scope, FRSC/route obligations, custody in transit, milestones |
| [05](file:///home/Sarugami/Documents/ProjectX/legal/pdi-technician-agreement.md) | Pre-Delivery Inspection (PDI) Technician Agreement | Independent inspector | `PDI_TECHNICIAN` | Inspection independence, checklist, evidence, pass/fail consequences |
| [06](file:///home/Sarugami/Documents/ProjectX/legal/mutual-nda.md) | Mutual Non-Disclosure Agreement | Prospective suppliers, partners, developers, advisers | — | Pre-contract confidentiality before onboarding |

### Documents you still need (not in this set — flagged for completeness)

| Document | With whom | Why it is separate |
| --- | --- | --- |
| **Contractor / team IP-assignment & confidentiality** | Developers, designers, part-time operators | Employment/contractor classification and IP vesting sit outside the marketplace terms |
| **Founder / shareholder agreement + vesting** | Co-founders, advisers | Equity, not marketplace participation |
| **Payment provider & PSP terms / merchant agreement** | Paystack (or alternate PSP) | Governed by the provider's own merchant agreement; see DR-01/DR-03 |
| **Cloud, messaging, maps, storage sub-processor terms** | AWS/R2, Twilio, Google/Mapbox | Vendor terms + data-processing addenda |
| **Data Processing Agreement (controller↔processor)** | Any vendor touching personal data | NDPA 2023 obligation — fold in where a vendor processes data for the Platform |
| **Insurance policies** | Insurer | Cover referenced in §limitation/indemnity clauses below |

## 3. Placeholders used in the drafts

Anything in `[SQUARE BRACKETS]` or `[●]` is a field to be completed before
execution. The most consequential are cross-referenced to the Decision Register:

| Placeholder | Decision ref | Notes |
| --- | --- | --- |
| Merchant of record / contracting structure | **DR-03 (OPEN)** | Decides whether the Platform or the supplier is MoR. Default drafting assumes **supplier is the supplier of record; Platform is facilitator**. |
| "escrow" vs "payment held pending fulfilment" | **DR-02 (OPEN)** | Drafts default to **"funds held pending fulfilment"** and only use "escrow" where the funds are held by a **licensed** PSP. Legal wording must be settled before publication. |
| Customer convenience fee % | Pricing policy | Seed default **4%** (range 3–5%). |
| Supplier commission % | Pricing policy | Seed default **7%** (range 5–8%). |
| Operator service fee / floor | Pricing policy | Default **₦2,500/day**; operator floor **₦20,000/day**. |
| Security deposit % | Pricing policy | Default **30%**. |
| Free-cancellation window / fee | **DR-05 (OPEN)** | Defaults **48 hours** / **20%**. |
| Standby / breakdown billing | **DR-05 (OPEN)** | Standby **50%** of daily rate; breakdown billing paused. |
| Dual-control threshold | **DR-06 (OPEN)** | Default **₦500,000**. |
| Required KYC document checklist | **DR-12 (OPEN)** | Drives verification schedule in the Supplier/Operator/Technician agreements. |
| PDI pass/fail standard + evidence | **DR-13 (OPEN)** | Drives PDI Technician Schedule 1. |
| Service areas & corridors | **DR-14 (OPEN)** | Abuja + Gwagwalada, Kuje, Bwari, Lugbe/Sabon Lugbe, Kubwa. |

## 4. Drafting notes (defensible defaults chosen)

- **Facilitator, not operator.** Every agreement preserves the Blueprint posture:
  the Platform is not the hirer, owner, employer or carrier. See the platform
  disclaimers already rendered in-product.
- **Independent contractor, not employment.** Operator, lowbed and technician
  drafting states no employment, no PAYE/pension obligation, and no exclusivity.
  This classification is called out as a **pre-launch legal question** in the
  development plan and must be confirmed against the Labour Act and any
  CBN/state guidance.
- **Money wording is conservative.** Because DR-02/DR-03 are open, drafts say
  funds are *received on the supplier's behalf and held pending fulfilment* by a
  licensed payment service provider, released against the documented release
  rules. This avoids implying the Platform is an unlicensed deposit-taker or a
  bank. **Do not publish the word "escrow" until counsel confirms.**
- **Release rules are quoted from code, not invented.** The payout-release guard
  in [payout-policy.ts](file:///home/Sarugami/Documents/ProjectX/apps/api/src/lib/payout-policy.ts)
  is the operative rule and is reproduced verbatim in the Supplier and Operator
  agreements.
- **Dual control is reproduced.** The second-approver rule for releases/refunds
  ≥ ₦500,000 is stated so counterparties understand why settlement can be
  delayed. See [finance-hardening.md](file:///home/Sarugami/Documents/ProjectX/docs/operations/finance-hardening.md).
- **Data protection.** All drafts incorporate the NDPA 2023 discipline already in
  the codebase: identity/financial documents are never exposed on public URLs
  (signed, expiring links only); operator customer-safe views exclude phone,
  ID documents and internal admin notes.
- **Electronic acceptance.** The product already authenticates by phone/OTP and
  records an immutable `AuditEvent` (actor, timestamp, before, after, reason,
  source channel). Drafts therefore use a **click-accept / OTP-verified
  acceptance** mechanism and cite the audit trail as the record of assent.
- **Versioning.** Per DR-04, each document carries a version and effective date;
  material changes require re-acceptance and are archived (append-only), not
  overwritten.

## 5. Open items before use (blocking)

1. **Counsel review** — all six documents, against NDPA 2023, FCCPC Act,
   CBN payment rules, Labour Act (worker classification), FRSC/VIO transport
   rules and state levies.
2. **Resolve DR-02 and DR-03** — escrow language and merchant-of-record
   structure. Both are referenced by every money clause.
3. **Confirm the KYC checklist (DR-12)** and **PDI standard (DR-13)** so the
   schedules in documents 02, 03 and 05 can be finalised.
4. **Confirm fee percentages and cancellation/refund policy (DR-05, DR-06)** —
   the numbers in the drafts are seed defaults, not approved values.
5. **Payment provider alignment** — confirm the PSP's merchant agreement permits
   funds to be held and released on the supplier's behalf as drafted (DR-01).

---

*Draft generated 2026-12-03 for internal business planning. Not legal advice.*
