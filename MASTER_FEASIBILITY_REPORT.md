# Abuja Heavy Machinery & Mobilisation Platform — Master Feasibility Report

**Document Version:** 1.0  
**Date:** 2026-12-09  
**Classification:** Confidential — Internal Use Only  
**Source Documents:** Master Blueprint (PDF), Founder Financial Model (XLSX), Software Development Process (PDF), Full Codebase (Prisma Schema, Shared Packages, Dev Plan)

---

## 1. EXECUTIVE SUMMARY

### 1.1 Business Identity
**Abuja Heavy Machinery & Mobilisation Platform** is an **operations-enabled marketplace** for heavy machinery rental in the **Abuja Federal Capital Territory (FCT)**, Nigeria. Unlike pure listing marketplaces (e.g., EquipmentShare, PlantFinder), this platform **owns the end-to-end fulfilment chain** — from search → quote → supplier confirmation → payment → pre-delivery inspection (PDI) → dispatch → daily operations → reconciliation → payout.

### 1.2 The Core Problem
- **Customer side:** Construction/mining firms in Abuja FCT struggle to reliably source vetted machinery with operators, transport (lowbeds), and compliance checks. Current process is offline, opaque, and fraught with no-shows, unqualified operators, and payment disputes.
- **Supplier side:** Machine owners (individuals & fleet companies) have idle assets, no structured demand channel, and bear collection risk.
- **Platform opportunity:** Insert a trust layer that **guarantees availability, qualifies operators, manages logistics, escrows payments, and provides audit-grade financial reconciliation** — taking a margin on each successful deployment.

### 1.3 Value Proposition
| Stakeholder | Value Delivered |
|-------------|-----------------|
| **Customer (Contractor/Mining Co.)** | One-click configured quote → guaranteed machine+operator+lowbed+PDI → daily visibility → single invoice |
| **Supplier (Machine Owner)** | Verified demand pipeline → operator matching handled → protected payment via escrow → timely payout |
| **Operator** | Digital profile → job matching → daily check-in → performance reputation |
| **Platform** | 3–8% take-rate on GMV + upsell fees (PDI, operator service, telemetry) → recurring, asset-light revenue |

---

## 2. BUSINESS MODEL & REVENUE ARCHITECTURE

### 2.1 Revenue Streams (Validated in Financial Model)

| Stream | Rate | Basis | Annual Projection (Pilot) |
|--------|------|-------|---------------------------|
| **Customer Convenience Fee** | 3–5% | Applied to total booking value (machine + operator + lowbed + PDI) | Primary revenue |
| **Supplier Commission** | 5–8% | Deducted from supplier payout (on machine rental component) | Core marketplace take |
| **Operator Service Fee** | ₦2,500/day | Per operator-day deployed (platform-managed operator pool) | High-margin recurring |
| **PDI Fee** | ₦15,000–25,000 | Per inspection (mandatory for new supplier/machine combos) | Mandatory upsell |
| **Telemetry/IoT Upsell** | ₦5,000–10,000/month | Per machine (GPS, fuel, utilisation telemetry) | Future ARR expansion |
| **Mining Vertical Premium** | +15–20% | On base rates for mining-compliant deployments (compliance gates, production tracking) | Vertical expansion |

### 2.2 Unit Economics (Reference Booking — Financial Model)
| Metric | Value | Notes |
|--------|-------|-------|
| **Reference GMV / Booking** | ₦2,125,000 | 14-day excavator hire + operator + lowbed + PDI |
| **Platform Revenue / Booking** | ₦237,500 | Blended take-rate ~11.2% |
| **Supplier Payout** | ₦1,593,750 | 75% of GMV (after commissions) |
| **Operator Payout** | ₦175,000 | ₦12,500/day × 14 days |
| **Lowbed Payout** | ₦100,000 | Round-trip transport |
| **PDI Cost (Platform)** | ₦25,000 | Technician + evidence capture |
| **Net Contribution / Booking** | ~₦150,000 | After direct costs, before opex |

### 2.3 Financial Targets (from Founder Model)
| Phase | Bookings/Month | Monthly GMV | Monthly Platform Revenue | Runway Target |
|-------|----------------|-------------|--------------------------|---------------|
| **Pilot (Months 1–3)** | 8–12 | ₦17–25M | ₦1.9–2.8M | Break-even on variable costs |
| **Ramp (Months 4–9)** | 25–40 | ₦53–85M | ₦5.9–9.5M | ₦15M/month revenue |
| **Scale (Months 10–18)** | 80–120 | ₦170–255M | ₦19–28M | Series A readiness |
| **Steady State (Year 2+)** | 200+ | ₦425M+ | ₦47M+ | Multi-city expansion |

### 2.4 Startup Capital Requirement: ₦15,000,000
| Allocation | Amount | % |
|------------|--------|---|
| Platform Development (Phases 1–5) | ₦7,500,000 | 50% |
| Pilot Operations (marketing, field ops, PDI technicians) | ₦4,500,000 | 30% |
| Working Capital (escrow float, payout reserves) | ₦2,000,000 | 13% |
| Contingency / Buffer | ₦1,000,000 | 7% |

---

## 3. PRODUCT SCOPE & CORE WORKFLOWS

### 3.1 Five-Step Configurator (Customer-Facing)
```
Step 1: Machine Selection     → Category, spec, location, dates
Step 2: Operator Selection    → Platform-managed pool or supplier-provided (with licence verification)
Step 3: PDI Selection         → Mandatory / Optional / Waived (risk-scored)
Step 4: Delivery/Logistics    → Lowbed matching (corridor-aware), loading/unloading requirements
Step 5: Price & Quote         → Itemised breakdown → Hold created (24h TTL) → Supplier ping
```

### 3.2 Multi-Resource Availability Engine
**Simultaneously checks four resource calendars:**
| Resource | Calendar Model | Conflict Resolution |
|----------|----------------|---------------------|
| **Machine** | MachineCalendar (bookings + maintenance blocks) | Hard conflict = reject |
| **Operator** | OperatorCalendar (assignments + leave) | Soft conflict = offer alternative |
| **Lowbed** | LowbedCalendar (trips + maintenance) | Corridor-aware substitution |
| **PDI Technician** | TechnicianCalendar (inspections + travel time) | Time-window scheduling |

> **Key Innovation:** Single atomic "hold" reserves all four resources or none — eliminates partial-booking failures.

### 3.3 Ping-to-Confirm Workflow (Supplier Side)
```
1. Platform creates HOLD (24h TTL) → reserves all 4 resources
2. WhatsApp/SMS sent to Supplier primary contact (Twilio)
3. Supplier taps "CONFIRM" or "DECLINE" in message
4. On CONFIRM: Hold → BOOKING_CONFIRMED, payment intent created
5. On DECLINE/Timeout: Hold released, resources freed, next supplier in queue pinged
6. Escalation: After 3 declines → platform ops alerted for manual sourcing
```

### 3.4 Booking State Machine (22 States)
```
DRAFT → QUOTE_GENERATED → HOLD_ACTIVE → SUPPLIER_PINGED
    → SUPPLIER_CONFIRMED → PAYMENT_PENDING → PAID
    → PDI_SCHEDULED → PDI_IN_PROGRESS → PDI_PASSED / PDI_FAILED / PDI_WAIVED
    → DISPATCH_SCHEDULED → DISPATCH_IN_PROGRESS → ON_SITE
    → ACTIVE → DAILY_CHECK_IN_PENDING → DAILY_CHECK_IN_COMPLETE (recurring)
    → COMPLETION_REQUESTED → COMPLETED
    → DISPUTE_OPENED (any state after PAID)
    → CANCELLED (terminal from multiple states)
```
**Enforced by code:** `BOOKING_TRANSITIONS` map in `packages/shared/src/states.ts` — illegal transitions throw `PRECONDITION_FAILED`.

### 3.5 Payment & Escrow Flow
```
Customer pays → Paystack/Flutterwave → Funds land in Platform Escrow Account
    → EscrowLedgerEntry created (immutable, append-only)
    → On PDI_PASSED + DISPATCH_COMPLETE: Supplier payout triggered (net of commission)
    → Operator payout triggered (₦2,500/day × days worked)
    → Lowbed payout triggered
    → Platform fee retained
    → Refund/Dispute: Admin dual-control approval required
```
**Escrow Model:** Double-entry internal ledger (`LedgerAccount` + `LedgerTransaction`) mirrors external flows for reconciliation.

### 3.6 Dispatch Milestone Chain (12 Steps)
```
1. LOWBED_ASSIGNED      2. LOWBED_EN_ROUTE_PICKUP
3. LOADING_STARTED      4. LOADING_COMPLETE
5. IN_TRANSIT           6. ARRIVED_SITE
7. UNLOADING_STARTED    8. UNLOADING_COMPLETE
9. PDI_ON_SITE          10. HANDOVER_COMPLETE
11. OPERATOR_BRIEFED    12. SITE_READY
```
Each milestone: GPS stamp + photo evidence + technician/customer sign-off → audit trail.

### 3.7 Pre-Delivery Inspection (PDI)
| PDI Type | Trigger | Evidence Required |
|----------|---------|-------------------|
| **Mandatory** | New supplier, new machine, >90 days since last PDI | 20+ photos (structural, hydraulic, safety, cab), checklist PDF, technician signature |
| **Optional** | Customer-requested | Configurable subset |
| **Waived** | Repeat deployment, same machine+operator+site within 30 days | Risk score < threshold, waiver logged |
| **Auto-Created** | Document expiry sweep (insurance, certification) | System-generated |

**Technician App:** Offline-capable, photo compression, GPS-tagged, auto-sync on connectivity.

### 3.8 Daily Check-In (Operations Monitoring)
- **Frequency:** Once per 24h shift (configurable per booking)
- **Capture:** Hours worked, fuel consumed, GPS location, condition flags, breakdown flag
- **Offline Sync:** Local SQLite → batch upload when online (`check_in_sync_batch` event)
- **SMS Fallback:** USSD/short-code for areas with no data (`check_in_sms_fallback` event)
- **Alerting:** Missed check-in > 6h → ops notification; Breakdown flag → immediate dispatch

### 3.9 Mining Vertical (Additive Expansion — Not Separate App)
**Activated by feature flag `mining_vertical_enabled` + pilot config.**
| Concept | Implementation |
|---------|----------------|
| **Pricing Bases** | HOURLY, DAILY, TONNE_KM, CUBIC_METRE, SHIFT, LUMP_SUM, PRODUCTION_BONUS |
| **Production Units** | TONNES, CUBIC_METRES, METRES_DRILLED, HOURS_OPERATED, SHIFTS_COMPLETED, CUSTOM |
| **Compliance Gates** | Mine licence, blasting cert, environmental permit, safety induction — all expiry-tracked |
| **Shift Arithmetic** | 12h/8h shifts, night differential, overtime rules, standby time |
| **Change Orders** | Variation detection (scope/rate/schedule) → dual-control approval → contract amendment |
| **Operator Eligibility** | Mining-specific certs (MINE_SAFETY, BLASTING, FIRST_AID, etc.) + medical fitness |

> **Architecture Decision:** Mining uses same `Booking`, `Machine`, `Operator` tables + extension tables (`MiningProject`, `MineSite`, `MiningShiftLog`, `MiningProductionRecord`). No schema fork.

---

## 4. TECHNICAL ARCHITECTURE

### 4.1 System Overview
```
┌─────────────────────────────────────────────────────────────┐
│                    MODULAR MONOLITH                         │
│  (Single deployable, clean domain boundaries, shared kernel)│
└─────────────────────────────────────────────────────────────┘
                              │
        ┌─────────────────────┼─────────────────────┐
        ▼                     ▼                     ▼
┌───────────────┐    ┌───────────────┐    ┌───────────────┐
│   @abuja/db   │    │ @abuja/shared │    │  @abuja/api   │  (planned)
│  (Prisma ORM) │    │  (Domain lib) │    │  (tRPC/REST)  │
└───────────────┘    └───────────────┘    └───────────────┘
        │                     │                     │
        └─────────────────────┼─────────────────────┘
                              ▼
                    ┌───────────────────┐
                    │   PostgreSQL 16   │
                    │   (Primary DB)    │
                    └───────────────────┘
                              │
        ┌─────────────────────┼─────────────────────┐
        ▼                     ▼                     ▼
┌───────────────┐    ┌───────────────┐    ┌───────────────┐
│  S3/R2 Blob   │    │  Twilio       │    │  Paystack/    │
│  (Evidence)   │    │  (WhatsApp/   │    │  Flutterwave  │
│               │    │   SMS)        │    │  (Payments)   │
└───────────────┘    └───────────────┘    └───────────────┘
```

### 4.2 Package Structure
| Package | Purpose | Key Contents |
|---------|---------|--------------|
| **@abuja/db** | Database layer | Prisma schema (2967 lines, 100+ models), migrations (17), seed scripts |
| **@abuja/shared** | Domain kernel | RBAC, state machines, admin controls, mining logic, organisations, analytics, IDs, errors |
| **@abuja/api** | Backend API | *Planned — tRPC procedures, background jobs, webhooks* |
| **@abuja/web** | Frontend | *Planned — Next.js, React, customer/supplier/operator portals* |

### 4.3 Database Schema — Core Domains (100+ Models)

#### 4.3.1 Identity & Access
- `User` — Platform users (customers, suppliers, operators, technicians, staff)
- `Organisation` — Multi-tenant customer organisations (construction firms, mining cos)
- `OrganisationMembership` — User↔Org with role (8 org roles: OWNER, ADMIN, PROCUREMENT_MANAGER, SITE_SUPERVISOR, FINANCE_OFFICER, OPERATOR_COORDINATOR, SAFETY_OFFICER, VIEWER)
- `Role` / `Permission` — Platform-level RBAC (33 roles, 100+ permissions)

#### 4.3.2 Supply Side
- `SupplierProfile` — KYC, verification status, commission rate, payout bank details
- `Machine` — Specs, category, location, owner (supplier), preferred lowbed, documents
- `OperatorProfile` — Licences, certifications, medical fitness, ratings, availability calendar
- `LowbedVehicle` — Capacity, corridor coverage, driver, documents
- `TechnicianProfile` — PDI certifications, zones, availability

#### 4.3.3 Demand & Booking
- `QuoteSession` — 5-step configurator state, hold expiry, selected resources
- `Booking` — Core entity (22-state machine), all resource FKs, pricing snapshot, dates
- `BookingResourceSnapshot` — Immutable copy of machine/operator/lowbed specs at booking time
- `DailyCheckIn` — Shift logs, fuel, GPS, breakdown flags, offline sync metadata
- `BreakdownReport` — Incident tracking, resolution SLA, cost attribution

#### 4.3.4 PDI & Dispatch
- `PDIOrder` — Inspection definition, checklist template, technician assignment
- `PDIEvidence` — Photos (S3 keys), checklist responses, signatures, GPS
- `DispatchMilestone` — 12-step chain, timestamps, evidence, responsible party

#### 4.3.5 Payments & Finance
- `PaymentIntent` — External gateway reference, amount, currency, status
- `EscrowLedgerEntry` — Immutable record of every escrow movement (in/out/hold/release)
- `Payout` — Supplier/operator/lowbed payout batches, status, bank ref
- `Refund` — Customer refunds, dual-control approved
- `Invoice` — Customer-facing, line items, VAT, payment status

#### 4.3.6 Financial Ledger (Internal, Double-Entry)
- `LedgerAccount` — 12 categories: ESCROW_CUSTOMER, ESCROW_SUPPLIER, ESCROW_OPERATOR, ESCROW_LOWBED, PLATFORM_REVENUE, PLATFORM_OPERATOR_FEE, PDI_REVENUE, TELEMETRY_REVENUE, COMMISSION_PAYABLE, PAYOUT_PENDING, TAX_PAYABLE, SUSPENSE
- `LedgerTransaction` — Immutable, balanced entries (debit/credit), booking-scoped
- `PostingRule` — 10 deterministic rules (e.g., "On PAID: debit ESCROW_CUSTOMER, credit PLATFORM_REVENUE + COMMISSION_PAYABLE + ESCROW_SUPPLIER + ESCROW_OPERATOR + ESCROW_LOWBED")
- `ReconciliationItem` — Matched sets (bank statement ↔ ledger), 4 matching rules: EXACT_AMOUNT_DATE, AMOUNT_TOLERANCE_DATE_WINDOW, REFERENCE_MATCH, COMPOSITE_MATCH
- `ReconciliationRun` — Batch jobs, status, matched/unmatched counts, reviewer

#### 4.3.7 Approvals & Governance
- `ApprovalRequest` — Maker-checker workflow (10 action types: PAYOUT_RELEASE, REFUND_ISSUE, COMMISSION_OVERRIDE, PDI_WAIVER, CONTRACT_AMENDMENT, SUPPLIER_ONBOARD, DOCUMENT_EXPIRY_OVERRIDE, RECONCILIATION_FORCE_MATCH, FEATURE_FLAG_TOGGLE, PILOT_INTERVENTION)
- `ApprovalDecision` — Approver, decision, rationale, timestamp
- `AuditEvent` — Immutable log of all state changes, PII accesses, config changes

#### 4.3.8 Mining Extensions
- `MiningProject` — Client, mine site, contract value, pricing base, dates
- `MineSite` — GPS polygon, corridors, compliance requirements, hazard zones
- `MiningShiftLog` — Shift-level production, downtime, fuel, operator
- `MiningProductionRecord` — Verified production (tonnes, m³), pricing base application
- `MiningChangeOrder` — Variation detection, approval, contract amendment

#### 4.3.9 Platform Operations
- `FeatureFlag` — 15+ flags (mining_vertical, pdi_mandatory, offline_checkin, dual_control_payouts, etc.) with rollout % and targeting
- `PilotConfig` — Pilot cohort definitions, intervention thresholds, debrief schedules
- `BackgroundJob` — DB-backed queue (payouts, reconciliation, document sweeps, notifications)
- `Document` — Generic document store (insurance, certs, licences) with expiry tracking
- `NotificationPreference` — Per-user channel preferences (WhatsApp, SMS, email, push)

### 4.4 Key Enums (50+)
`BookingStatus` (22), `PaymentStatus` (13), `PdiStatus` (8), `DispatchMilestoneType` (12), `MachineCategory` (15), `OperatorLicenceClass` (8), `Vertical` (CONSTRUCTION, MINING), `PricingBase` (7), `ProductionUnit` (6), `ApprovalAction` (10), `LedgerAccountCategory` (12), `ReconciliationMatchRule` (4), `FeatureFlagKey` (15+), `OrganisationRole` (8), `PlatformRole` (25)

---

## 5. GOVERNANCE, SECURITY & COMPLIANCE

### 5.1 RBAC Matrix (33 Roles, 100+ Permissions)
**Platform Roles (25):** PLATFORM_ADMIN, OPERATIONS_MANAGER, FINANCE_CONTROLLER, COMPLIANCE_OFFICER, SUPPORT_AGENT, PDI_COORDINATOR, DISPATCH_COORDINATOR, PILOT_MANAGER, ANALYST, etc.

**Supplier Roles (4):** SUPPLIER_OWNER, SUPPLIER_FLEET_MANAGER, SUPPLIER_FINANCE, SUPPLIER_VIEWER

**Customer Org Roles (8):** OWNER, ADMIN, PROCUREMENT_MANAGER, SITE_SUPERVISOR, FINANCE_OFFICER, OPERATOR_COORDINATOR, SAFETY_OFFICER, VIEWER

**Operator/Technician Roles:** OPERATOR, PDI_TECHNICIAN, LOWBED_DRIVER

> **Enforcement:** `ROLE_PERMISSIONS` map (platform) + `ORG_ROLE_PERMISSIONS` map (customer orgs) in `packages/shared/src/rbac.ts`. Every API procedure checks `hasPermission(user, permission)`.

### 5.2 Maker-Checker (Dual Control) — 10 Protected Actions
| Action | Maker Role | Checker Role | SLA |
|--------|------------|--------------|-----|
| PAYOUT_RELEASE | OPERATIONS_MANAGER | FINANCE_CONTROLLER | 4h |
| REFUND_ISSUE | SUPPORT_AGENT | FINANCE_CONTROLLER | 2h |
| COMMISSION_OVERRIDE | OPERATIONS_MANAGER | PLATFORM_ADMIN | 24h |
| PDI_WAIVER | PDI_COORDINATOR | COMPLIANCE_OFFICER | 1h |
| CONTRACT_AMENDMENT | PROCUREMENT_MANAGER | LEGAL_COUNSEL | 48h |
| SUPPLIER_ONBOARD | OPERATIONS_MANAGER | COMPLIANCE_OFFICER | 24h |
| DOCUMENT_EXPIRY_OVERRIDE | COMPLIANCE_OFFICER | PLATFORM_ADMIN | 24h |
| RECONCILIATION_FORCE_MATCH | FINANCE_CONTROLLER | PLATFORM_ADMIN | 4h |
| FEATURE_FLAG_TOGGLE | PLATFORM_ADMIN | PLATFORM_ADMIN (self-approval blocked) | Immediate |
| PILOT_INTERVENTION | PILOT_MANAGER | PLATFORM_ADMIN | 2h |

**Implementation:** `ApprovalRequest` + `ApprovalDecision` models, `requestApproval()` / `decideApproval()` in `admin-controls.ts`. Self-approval blocked. Audit trail immutable.

### 5.3 PII Masking Policy (7 Data Types)
| PII Type | Masking Rule | Unmasked For |
|----------|--------------|--------------|
| Phone | Last 4 digits only (`+234-***-***-1234`) | Platform admins, assigned ops, counterparty on confirmed booking |
| Email | Domain only (`u***@domain.com`) | Same as phone |
| Government ID (NIN/BVN) | Last 4 only (`****-****-****-1234`) | Compliance officer, onboarding |
| Bank Account | Last 4 only (`****1234`) | Finance controller, payout processing |
| Address | LGA/City only (`Abuja Municipal, FCT`) | Dispatch, site supervisor |
| License/Cert Number | Last 4 only | PDI coordinator, compliance |
| GPS Coordinates (Residential) | Rounded to 0.01° (~1km) | Analytics, heatmaps |

**Implementation:** `maskPii(value, type, requesterRole)` in `admin-controls.ts` — applied at API serialization layer.

### 5.4 Audit Logging
- **All** state transitions, PII accesses, config changes, approval decisions, reconciliation runs → `AuditEvent`
- **Immutable:** Append-only, cryptographic hash chain (planned)
- **Retention:** 7 years minimum (regulatory)
- **Query:** Filterable by actor, entity, action, date range, correlation ID

### 5.5 Feature Flags & Staged Rollouts
| Flag | Default | Rollout Target | Purpose |
|------|---------|----------------|---------|
| `mining_vertical_enabled` | false | Pilot orgs only | Mining vertical activation |
| `pdi_mandatory_new_supplier` | true | All | Risk control |
| `offline_checkin_enabled` | true | All operators | Field resilience |
| `dual_control_payouts` | true | All | Financial control |
| `supplier_auto_ping` | true | All | Speed to confirm |
| `sms_fallback_enabled` | true | All | Connectivity resilience |
| `reconciliation_auto_match` | false | Finance team only | Gradual automation |
| `telemetry_ingestion` | false | Future | IoT preparation |

---

## 6. DELIVERY PLAN (9 Phases — ~6–7 Months to Pilot)

| Phase | Duration | Focus | Key Deliverables | Exit Criteria |
|-------|----------|-------|------------------|---------------|
| **1. Foundation** | 3 weeks | DB, Auth, RBAC, Org model | Prisma schema v1, login, org invites, roles | Seed org + 3 users login |
| **2. Supply Onboarding** | 3 weeks | Supplier KYC, Machine/Operator/Lowbed/Tech CRUD | Supplier portal v1, document upload, verification workflow | 10 suppliers verified |
| **3. Configurator & Quote** | 4 weeks | 5-step wizard, availability engine, hold logic | Customer portal v1, quote PDF, hold TTL | 20 quotes generated |
| **4. Booking & Payments** | 4 weeks | State machine, Paystack/Flutterwave, escrow ledger | Booking flow, payment webhook, payout initiation | 5 paid bookings |
| **5. PDI & Dispatch** | 3 weeks | PDI orders, evidence, 12-milestone dispatch | Technician app (offline), dispatch tracking | 3 dispatches completed |
| **6. Daily Ops & Check-in** | 3 weeks | Daily check-in, offline sync, SMS fallback, breakdown | Operator mobile web, ops dashboard | 14-day run with 0 missed check-ins |
| **7. Finance & Reconciliation** | 3 weeks | Double-entry ledger, posting rules, reconciliation engine, dual-control | Month-end close, bank match >95% auto | 1 clean month-end |
| **8. Pilot Tooling & Mining** | 3 weeks | Feature flags, pilot configs, mining extensions, analytics | Pilot cohort management, mining project setup | 2 mining pilots live |
| **9. Hardening & Launch** | 2 weeks | Load test, security audit, docs, runbooks, runbook drills | 99.9% uptime SLA, <200ms p95 API | Pilot go-live |

**Total:** ~26 weeks (6.5 months) to pilot launch with 2–3 customer orgs, 10+ suppliers, 20+ machines.

### 6.1 Team Structure (Per Phase)
| Role | Phase 1–3 | Phase 4–6 | Phase 7–9 |
|------|-----------|-----------|-----------|
| **Tech Lead / Architect** | 1 | 1 | 1 |
| **Backend Engineers** | 2 | 3 | 3 |
| **Frontend Engineers** | 1 | 2 | 2 |
| **Mobile/Field Engineer** | 0 | 1 | 1 |
| **DevOps / Infra** | 0.5 | 1 | 1 |
| **QA / Test Engineer** | 0.5 | 1 | 1 |
| **Product Manager** | 1 | 1 | 1 |
| **Operations / Pilot Manager** | 0 | 1 | 2 |
| **PDI Technicians (Contract)** | 0 | 2 | 4 |

---

## 7. OPERATIONAL MODEL

### 7.1 Supplier Acquisition
- **Target:** 50+ verified suppliers in Abuja FCT by pilot end
- **Channels:** Direct outreach (industrial areas: Idu, Garki, Maitama), equipment yards, industry associations (CEPAD, FCT Chamber)
- **Onboarding SLA:** 5 business days (KYC → document verification → test PDI → profile live)
- **Commission Negotiation:** 5% (large fleets) → 8% (single owners), volume tiers

### 7.2 Customer Acquisition
- **Target:** 10+ active customer orgs (construction, mining, infrastructure) by pilot end
- **Channels:** Procurement departments, project managers, industry events, referrals
- **Onboarding:** Org creation → role assignment → first quote session (guided)

### 7.3 Field Operations
| Function | Headcount (Pilot) | SLA |
|----------|-------------------|-----|
| **PDI Technicians** | 4 (2 teams of 2) | 24h from booking confirmation to PDI complete |
| **Dispatch Coordinators** | 2 | 2h milestone updates |
| **Operations Managers** | 2 | Issue resolution <4h |
| **Customer Success** | 1 | First response <1h |

### 7.4 Financial Operations
- **Payout Cycle:** T+1 after `DISPATCH_MILESTONE_12` (HANDOVER_COMPLETE) + `DAILY_CHECK_IN_COMPLETE` for day 1
- **Reconciliation:** Daily auto-match, weekly manual review, monthly close by 5th business day
- **Escrow Float:** Minimum ₦5M maintained (covers 2–3 concurrent bookings)
- **Tax Compliance:** WHT deduction (5% on supplier payouts), VAT (7.5% on platform fees), monthly remittance

---

## 8. RISK REGISTER & MITIGATIONS

| # | Risk | Likelihood | Impact | Mitigation |
|---|------|------------|--------|------------|
| **R1** | Supplier no-show after confirm | Medium | High | Hold deposit (₦50k), penalty clause, backup supplier pool |
| **R2** | Operator unqualified / no-show | Medium | High | Mandatory licence verification, platform-managed operator pool, ratings |
| **R3** | Payment gateway downtime | Low | High | Dual gateway (Paystack + Flutterwave), manual bank transfer fallback |
| **R4** | PDI technician shortage | Medium | Medium | Cross-train lowbed drivers, regional technician network, SLA penalties |
| **R5** | Customer disputes machine condition | Medium | High | PDI evidence immutable, photo GPS + timestamp, dual-sign handover |
| **R6** | Regulatory change (mining, labour) | Low | High | Compliance officer role, document expiry tracking, legal counsel retainer |
| **R7** | Data breach / PII leak | Low | Critical | PII masking at API layer, encryption at rest, audit logs, Sentry monitoring |
| **R8** | Platform downtime during booking | Low | High | Modular monolith → single deploy, health checks, rollback <5min, status page |
| **R9** | Mining vertical scope creep | Medium | Medium | Feature flag gated, additive schema only, pilot config isolation |
| **R10** | Cash flow / escrow float insufficiency | Low | Critical | ₦5M minimum float, weekly forecast, credit line with bank |

---

## 9. KEY METRICS & SUCCESS CRITERIA

### 9.1 North Star Metric
**Weekly Active Bookings** — Bookings in `ACTIVE` or `ON_SITE` state at week-end.

### 9.2 Pilot Success Criteria (Month 3)
| Metric | Target |
|--------|--------|
| Verified Suppliers | ≥ 20 |
| Active Customer Orgs | ≥ 5 |
| Completed Bookings | ≥ 15 |
| Platform Revenue | ≥ ₦3.5M/month |
| Supplier NPS | ≥ 40 |
| Customer NPS | ≥ 45 |
| PDI Pass Rate | ≥ 90% |
| Check-in Compliance | ≥ 95% |
| Reconciliation Auto-Match | ≥ 90% |
| Payout SLA (T+1) | ≥ 95% |

### 9.3 Series A Readiness (Month 12)
| Metric | Target |
|--------|--------|
| Monthly GMV | ₦100M+ |
| Monthly Platform Revenue | ₦10M+ |
| Active Suppliers | 100+ |
| Active Customer Orgs | 30+ |
| Cities | Abuja + 1 (Lagos or Port Harcourt) |
| Mining Vertical Revenue | 20% of total |
| Gross Margin | > 60% |
| CAC Payback | < 6 months |

---

## 10. TECHNOLOGY STACK SUMMARY

| Layer | Technology | Rationale |
|-------|------------|-----------|
| **Language** | TypeScript (strict) | End-to-end type safety, shared kernel |
| **Runtime** | Node.js 20 LTS | Mature, performant, wide talent pool |
| **Database** | PostgreSQL 16 | ACID, JSONB, PostGIS (geospatial), mature |
| **ORM** | Prisma 5 | Type-safe, migration management, performant |
| **API** | tRPC (planned) | End-to-end types, no codegen, RPC-style |
| **Auth** | NextAuth.js / Clerk (planned) | SSO, MFA, org support |
| **Payments** | Paystack + Flutterwave | Nigeria market leaders, webhooks, split payments |
| **Messaging** | Twilio (WhatsApp Business API + SMS) | Nigeria reach, template management |
| **Storage** | S3-compatible (R2 / MinIO) | Evidence photos, PDFs, cost-effective |
| **Maps** | Google Maps Platform + Mapbox fallback | Geocoding, corridors, navigation |
| **Observability** | Sentry (errors), Prometheus/Grafana (metrics) | Full-stack visibility |
| **Background Jobs** | DB-backed queue (Prisma) | No Redis dependency, transactional enqueue |
| **Feature Flags** | Homegrown (PilotConfig + FeatureFlag models) | Audit trail, targeting, rollout % |
| **Testing** | Vitest (unit), Playwright (e2e), k6 (load) | Fast, modern, CI-friendly |
| **CI/CD** | GitHub Actions → Railway/Render/VPS | Simple, cost-effective |
| **Infra** | Single VPS (pilot) → Kubernetes (scale) | Start simple, migrate when needed |

---

## 11. COMPETITIVE LANDSCAPE & DIFFERENTIATION

| Competitor | Model | Gap We Fill |
|------------|-------|-------------|
| **EquipmentShare (US)** | Marketplace + telematics | Not in Nigeria, no operator/logistics bundle |
| **PlantFinder / PlantHire (UK/SA)** | Listing directory | No fulfilment, no payment protection, no PDI |
| **Local WhatsApp brokers** | Informal brokerage | No verification, no escrow, no accountability, no data |
| **Direct supplier relationships** | Bilateral | No diversification, no backup, no standardised process |
| **Our Platform** | **Operations-enabled marketplace** | **Full fulfilment stack + financial control + mining-ready** |

**Moats (in order of strength):**
1. **Operational complexity** — 4-resource atomic hold, 12-milestone dispatch, PDI evidence chain
2. **Financial infrastructure** — Double-entry ledger, escrow, reconciliation, dual-control
3. **Regulatory readiness** — Mining compliance gates, document expiry automation, WHT/VAT automation
4. **Data network effect** — Utilisation data → better pricing → better matching → more supply/demand
5. **Field operations capability** — PDI technician network, dispatch coordination, offline-first apps

---

## 12. OPEN QUESTIONS & DECISIONS NEEDED

| # | Question | Status | Owner | Deadline |
|---|----------|--------|-------|----------|
| **Q1** | Finalise Paystack vs Flutterwave primary (or both at launch)? | Open | Finance Lead | Phase 4 start |
| **Q2** | PDI technician employment model: employees vs contractors? | Open | Ops Lead | Phase 2 end |
| **Q3** | Insurance partner for machine-in-transit / on-site coverage? | Research | Legal/Compliance | Phase 5 start |
| **Q4** | Telemetry hardware partner (GPS/fuel sensors) for Phase 2? | Research | Tech Lead | Phase 7 |
| **Q5** | Legal entity structure: Platform Ltd + Escrow Trust? | Open | Founders | Pre-launch |
| **Q6** | Data residency: Keep all data in Nigeria (NDPR)? | Decided: Yes | Tech Lead | Phase 1 |
| **Q7** | Pricing for mining vertical: % premium or fixed uplift? | Open | Product/Finance | Phase 8 |
| **Q8** | API vs tRPC for external integrations (ERP, accounting)? | Leaning tRPC | Tech Lead | Phase 6 |

---

## 13. APPENDICES

### 13.1 File Inventory (Codebase)
```
/home/Sarugami/Documents/ProjectX/
├── abuja-heavy-machinery-dev-plan.md          # 580+ lines — master dev plan
├── .env.example                               # All env vars (DB, Twilio, Paystack, Maps, Sentry, Flags)
├── package.json                               # pnpm workspace root
├── packages/
│   ├── db/
│   │   ├── prisma/
│   │   │   ├── schema.prisma                  # 2967 lines — 100+ models, 50+ enums
│   │   │   ├── migrations/ (17 migrations)    # Full schema evolution history
│   │   │   └── seed.ts                        # Dev seed data
│   │   ├── src/index.ts                       # PrismaClient export
│   │   └── package.json
│   └── shared/
│       ├── src/
│       │   ├── rbac.ts                        # 550+ lines — 33 roles, 100+ permissions
│       │   ├── states.ts                      # Booking (22) + Payment (13) state machines
│       │   ├── admin-controls.ts              # 850+ lines — PII, dual-control, ledger, recon, alerts
│       │   ├── mining.ts                      # 470+ lines — mining vertical domain logic
│       │   ├── organisations.ts               # Org membership lifecycle, invitations
│       │   ├── analytics.ts                   # 59 event types across all funnels
│       │   ├── ids.ts                         # UUID + OTP generators
│       │   ├── errors.ts                      # Canonical error taxonomy
│       │   └── index.ts                       # Barrel export
│       └── package.json
├── Abuja Heavy Machinery & Mobilisation Platform — Master Blueprint.pdf
├── Abuja_Heavy_Machinery_Founder_Financial_Model.xlsx
└── Abuja_Heavy_Machinery_Platform_Software_Development_Process.pdf
```

### 13.2 Glossary
| Term | Definition |
|------|------------|
| **GMV** | Gross Merchandise Value — total booking value before platform fees |
| **PDI** | Pre-Delivery Inspection — physical verification of machine condition |
| **Lowbed** | Heavy-haul trailer for transporting machinery |
| **Corridor** | Defined transport route (e.g., "Abuja-Kubwa", "Abuja-Gwagwalada") |
| **Hold** | 24h reservation of all 4 resources (machine, operator, lowbed, technician) |
| **Escrow** | Platform-held funds released on milestone completion |
| **Maker-Checker** | Dual-control approval: one creates, another authorises |
| **Reconciliation** | Matching bank statements to internal ledger entries |
| **Pilot Config** | Cohort definition + intervention thresholds for controlled rollout |

---

## 14. CONCLUSION & NEXT STEPS

### 14.1 Feasibility Assessment: **VIABLE WITH CONDITIONS**

**Strengths:**
- Clear, large addressable market (Abuja FCT construction + mining spend > ₦200B/year)
- Defensible operational moat (not a thin marketplace)
- Multiple revenue streams with healthy unit economics
- Mining vertical provides expansion vector without platform fork
- Strong financial discipline (double-entry, reconciliation, dual-control from Day 1)
- Regulatory-ready architecture (NDPR, mining compliance, tax automation)

**Risks to Validate:**
1. **Supplier density** — Can we onboard 20+ verified suppliers in 8 weeks? (Phase 2 test)
2. **Customer willingness to pay** — 3–5% convenience fee + PDI fee acceptance? (Phase 3 quotes)
3. **Field operations execution** — PDI technician reliability, dispatch coordination at scale?
4. **Payment gateway stability** — Dual gateway integration complexity?

### 14.2 Immediate Next Steps (Week 1–2)
1. **Finalise legal entity & escrow structure** — Engage Nigerian corporate counsel
2. **Confirm payment gateway contracts** — Paystack + Flutterwave commercial terms
3. **Recruit founding team** — Tech Lead, 2 Backend, 1 Frontend, 1 Ops Manager
4. **Set up infrastructure** — PostgreSQL (Neon/Supabase), S3 (R2), Sentry, GitHub Actions
5. **Begin Phase 1 sprint** — DB schema, Auth, RBAC, Org model (see `abuja-heavy-machinery-dev-plan.md`)

### 14.3 Document Usage
This master feasibility report synthesizes **all** codebase artifacts (Prisma schema, shared domain library, dev plan) and reference documents (Blueprint PDF, Financial Model XLSX, Process PDF) into a single source of truth. Use it to:
- Build the **investor deck** (extract Sections 1, 2, 9, 11)
- Write the **PRD/technical spec** (expand Sections 3, 4, 5)
- Plan **sprints** (follow Phase breakdown in Section 6)
- Design **operational playbooks** (Section 7)
- Track **KPIs** (Section 9)
- Manage **risks** (Section 8)

---

**End of Master Feasibility Report**  
*Generated from comprehensive codebase analysis — 2026-12-09*