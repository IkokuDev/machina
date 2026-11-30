# Abuja Heavy Machinery & Mobilisation Platform
## Full Software Development Plan

---

## 1. What We Are Building

An operations-enabled marketplace for heavy machinery rental in Abuja FCT and satellite corridors (Gwagwalada, Kuje, Bwari, Lugbe/Sabon Lugbe, Kubwa).

The platform coordinates four scarce resources per booking: machine, operator, lowbed, and PDI technician. It provides a single transparent price, verified supply, escrow-backed settlement, and dispatch evidence. It is not a directory. It is a coordination engine.

**Delivery format:** Mobile-first responsive web + WhatsApp/SMS notifications + admin command centre. No native apps in v1.

---

## 2. Financial Context (From Founder Model)

| Item | Value |
|---|---|
| Startup capital target | ₦15,000,000 |
| MVP build budget | ₦4,500,000 |
| Design, QA, security | ₦1,000,000 |
| Legal & compliance | ₦900,000 |
| Supplier onboarding | ₦900,000 |
| Launch sales & marketing | ₦800,000 |
| Ops setup & tools | ₦400,000 |
| Liquidity reserve | ₦6,500,000 |
| Reference GMV per booking | ₦2,125,000 |
| Platform revenue per booking | ₦237,500 (4% customer fee + 7% supplier commission + ₦2,500/day operator fee) |
| Variable cost per booking | ₦35,000 |
| Contribution per booking | ₦202,500 |
| Break-even | 13 bookings/month at ₦2.5m fixed monthly costs |
| Year 1 target | 27 bookings/month by M12 |
| Year 3 target | 83 bookings/month by M36 |

Revenue streams: customer convenience fee (3–5%), supplier commission (5–8%), operator service fee, PDI/telemetry upsells.

---

## 3. User Roles

| Role | Key Actions | Sensitive Gate |
|---|---|---|
| Customer/Contractor | Configure, book, pay, check in, report issues | Own contracts/invoices |
| Company Admin | Manage users, approve company bookings | Company-level approvals |
| Machine Owner | List machines, confirm jobs, accept payouts | Edit own assets |
| Operator | Accept assignment, check in, submit evidence | Assigned jobs only |
| Lowbed Provider | Confirm mobilisation, update milestones | Assigned dispatches |
| PDI Technician | Accept inspection, complete checklist, upload evidence | Submit findings |
| Operations Agent | Coordinate confirmations, dispatch, exceptions | Modify operational statuses |
| Finance Agent | Reconcile payments, escrow, payouts | Approve within limits |
| Compliance/Admin | Verify identity, documents, sanctions | Approve/suspend suppliers |
| Super Admin | Configure pricing, policies, integrations | Full access + dual-control for critical actions |

RBAC with organisation-level tenancy. Every sensitive action records: actor, timestamp, old value, new value, reason, source channel.

---

## 4. Product Scope

### 4.1 MVP In-Scope

**Customer**
- Phone verification and account creation
- Contractor/company profile
- Five-step machine-package configurator
- Equipment search: category, capacity, attachment, location, price, availability
- Site location: address, map pin, manual locality
- Dry/wet lease selection
- Operator selection + bring-your-own-operator upload
- Lowbed mobilisation calculation
- Optional PDI selection
- Itemised invoice and price breakdown
- Booking hold and confirmation workflow
- Payment initiation and escrow status
- Booking timeline, documents, messages, support escalation
- Customer check-in, acceptance, and issue reporting

**Supplier**
- Machine owner KYC/business verification and onboarding
- Machine listing: specs, attachments, photos, rate cards, minimum days, owner-lock rules
- Availability calendar with manual blocking
- Operator profiles: certificates, competencies, daily rates, service areas
- Lowbed profiles: vehicle capacity, routes, rates, availability
- One-tap booking confirmation via web/WhatsApp/SMS
- Dispatch milestones and payout visibility

**Field Operations**
- PDI assignment, checklist, photo/video evidence, pass/fail
- Dispatch milestones: 12-step chain from confirmed to rental active
- Daily operator check-in for weak connectivity
- Three statuses: Active Work, Client Standby, Machine Breakdown
- Hour-meter photo + optional GPS/geofence
- Breakdown, replacement, cancellation, dispute workflows

**Admin Command Centre**
- Supplier and document verification queue
- Machine, operator, lowbed, technician management
- Booking orchestration board
- Held booking confirmation queue
- Escrow and payout controls
- Pricing floors, markup rules, approval limits
- PDI and breakdown monitoring
- Dispute case management
- KPI dashboards, audit log, exportable reports

### 4.2 Out of Scope for MVP
- ML-based dynamic pricing
- Auto payment release without evidence
- Native iOS/Android apps
- Telematics hardware
- Interstate logistics / multi-country settlement
- Marketplace-wide open bidding
- Automated legal adjudication
- Full accounting/ERP replacement

---

## 5. Core Workflows

### 5.1 Five-Step Configurator (stateful quote session, session-persistent)
1. **Base** — machine category, class, capacity, attachment, site, service corridor
2. **Operator** — platform operator or upload own credentials; enforce owner-lock rules
3. **Schedule** — start/end dates, minimum duration, dry/wet lease, fuel consumption estimate
4. **Add-ons** — lowbed mobilisation, optional PDI, escort/special-access charges
5. **Checkout** — full itemised breakdown: rental, operator, fuel, mobilisation, PDI, platform fee, taxes, deposit, milestones, cancellation policy, expiry time

### 5.2 Multi-Resource Availability Check
A booking is confirmable only when ALL of these overlap:
- Machine available
- Operator available (or customer-provided operator accepted)
- Lowbed with adequate payload available
- PDI technician available (if selected)
- Minimum rental duration and corridor rules satisfied
- Supplier confirmed within hold window

Temporary hold: 30–60 minutes. Auto-expires and restores inventory if unconfirmed.

### 5.3 Ping-to-Confirm Flow
1. Customer submits quote request
2. System creates `PENDING_CONFIRMATION` and reserves inventory
3. Owner, operator, lowbed provider, PDI technician receive secure confirmation link (WhatsApp/SMS, no financial data in message)
4. Each party confirms, declines, or requests admin callback
5. All mandatory confirm → `AWAITING_PAYMENT`
6. Any decline or SLA expiry → release hold, offer alternatives
7. Operations override: recorded reason + named agent

### 5.4 Booking State Machine
```
DRAFT → QUOTED → PENDING_CONFIRMATION → AWAITING_PAYMENT → PAID
     → PDI_PENDING → DISPATCH_READY → IN_TRANSIT → DELIVERED
     → ACTIVE → COMPLETION_PENDING → COMPLETED

Exception: EXPIRED | DECLINED | CANCELLED | PDI_FAILED | SWAP_REQUIRED
           | BREAKDOWN | DISPUTED | REFUNDED
```

### 5.5 Payment State Machine
```
INITIATED → REQUIRES_ACTION → AUTHORISED → CAPTURED → HELD
          → PARTIALLY_RELEASED → RELEASED

Exception: FAILED | CANCEL_PENDING | REFUND_PENDING | REFUNDED
           | RECONCILIATION_REQUIRED
```

### 5.6 Dispatch Milestones (12 steps)
1. Booking confirmed
2. PDI scheduled
3. PDI passed or waiver approved
4. Yard release approved
5. Lowbed assigned
6. Loading started
7. Machine departed
8. Machine arrived at site
9. Machine unloaded
10. Operator arrived
11. Customer accepted handover
12. Rental active

Each milestone: owner, timestamp, optional location, evidence requirements, SLA, exception path.

### 5.7 Payout Rules
- Rentals < 7 days: full deposit before dispatch
- Longer: milestone tranches (mobilisation / delivery+handover / accepted work periods)
- PDI failure before loading: allow swap, refund, or revision without dispatch cost
- Breakdown: pause/adjust billable time per evidence and policy
- Supplier payout: release only after milestone evidence + dispute window
- Manual release: reason + approving user + audit trail required
- **Never store card details**

---

## 6. Technical Architecture

### 6.1 Stack Choice
**Modular monolith** with clean domain boundaries — not microservices. Business rules are still being validated; premature service splitting adds coordination cost with no current benefit.

### 6.2 Components

| Component | Purpose |
|---|---|
| Web frontend | Responsive customer, supplier, field, admin UIs |
| Backend API | Auth, booking, pricing, availability, dispatch, payments, reporting |
| Relational DB | Transactional source of truth |
| Object storage | Photos, identity docs, PDI videos, invoices, evidence |
| Job queue | Expiry timers, notifications, reminders, reconciliation, KPI aggregation |
| Search/index layer | Equipment and provider discovery |
| Notification gateway | WhatsApp provider, SMS, email, in-app |
| Payment gateway adapter | Collection, webhooks, refunds, reconciliation |
| Maps/geospatial adapter | Geocoding, distance, corridor, geofence |
| Analytics/reporting replica | Operational and financial dashboards |

### 6.3 Recommended Tech Stack

**Frontend:** React (or Next.js for SSR), Tailwind CSS, PWA for offline/low-bandwidth support.

**Backend:** Node.js (TypeScript) or Python (FastAPI) — either works; the team's strongest stack wins. TypeScript recommended for type safety across a large domain model.

**Database:** PostgreSQL — mature, strong JSONB support, proven for financial ledgers.

**Queue:** BullMQ (Redis-backed) or pg-boss (PostgreSQL-backed, fewer infrastructure dependencies).

**Object storage:** AWS S3 or Cloudflare R2. Signed URLs for all document/media access.

**Notifications:** Twilio (WhatsApp Business API + SMS) + SendGrid (email).

**Payments:** Paystack or Flutterwave (both licensed in Nigeria, support NGN, webhooks, refunds).

**Maps:** Google Maps Platform or Mapbox — geocoding, distance matrix, corridor polygon.

**Hosting:** Railway, Render, or AWS (ECS + RDS) — start simple, scale later.

**CI/CD:** GitHub Actions. Environments: dev, staging, production. Feature flags (Unleash or LaunchDarkly).

**Monitoring:** Sentry (errors), Datadog or Grafana Cloud (metrics/logs).

### 6.4 Domain Modules (17)
1. Identity and access
2. Organisations and users
3. Supplier compliance
4. Machines and attachments
5. Operators and credentials
6. Lowbeds and haulage routes
7. Locations and service corridors
8. Availability and holds
9. Pricing and quote calculation
10. Bookings and contracts
11. PDI and inspection evidence
12. Dispatch and milestones
13. Daily check-ins and hour-meter records
14. Payments, escrow ledger, refunds, payouts
15. Disputes and incidents
16. Notifications and communications
17. Reporting, audit, and configuration

### 6.5 Core Data Model (28 entities)

```
User, Organisation, RoleAssignment
SupplierProfile, ComplianceDocument
Machine, MachineAttachment, MachineRateCard, MachineAvailabilityBlock
OperatorProfile, OperatorCredential
LowbedVehicle, LowbedRateCard
TechnicianProfile
SiteLocation
QuoteSession, QuoteLineItem
AvailabilityHold
Booking, BookingParticipant, BookingMilestone
PDIOrder, PDIResult, EvidenceAsset
DailyCheckIn
BreakdownIncident, DisputeCase
PaymentIntent, EscrowLedgerEntry, Payout, Refund
Notification, AuditEvent
```

**Immutable financial ledger entries. Append-only audit events. No deletion of operational evidence — use corrections and superseding records.**

### 6.6 Key API Endpoints

```
POST   /auth/verify-phone
GET    /machines/search
POST   /quotes
POST   /quotes/{id}/hold
POST   /holds/{id}/confirm
POST   /bookings
GET    /bookings/{id}
POST   /bookings/{id}/participants/{participant}/confirm
POST   /bookings/{id}/pdi
POST   /bookings/{id}/payment-intent
POST   /bookings/{id}/milestones/{milestone}/complete
POST   /bookings/{id}/daily-check-ins
POST   /bookings/{id}/breakdown
POST   /bookings/{id}/dispute
POST   /webhooks/payment-provider
POST   /webhooks/whatsapp
GET    /admin/dashboard
```

Idempotency keys required on: quote creation, payment operations, webhook handling, booking confirmation, payout actions.

---

## 7. Pricing Rules

### 7.1 Configurable Inputs
- Machine daily rate, minimum rental days, attachment surcharge
- Operator daily all-in rate, operator service fee
- Dry/wet lease fuel method, estimated fuel burn, diesel reference price (effective-dated)
- Lowbed base rate, distance and tonnage surcharge
- PDI fee
- Customer convenience fee (3–5% range, configurable)
- Supplier commission (5–8% range, configurable)
- Taxes, service charges
- Cancellation, standby, breakdown, demobilisation rules

### 7.2 Safeguards
- Enforce minimum operator floor prices by machine class and corridor
- Block negative, zero, or stale rates from publishing
- Record exact rate-card version on every quote
- Quote expiry (fuel, lowbed, availability costs change)
- Approval required for manual discounts beyond threshold
- Separate customer-facing total from internal supplier payout

### 7.3 Reference Order (5-day CAT 320)
| Line | Amount |
|---|---|
| Machine (₦350,000/day × 5) | ₦1,750,000 |
| Operator (₦25,000/day × 5) | ₦125,000 |
| Round-trip lowbed | ₦250,000 |
| Base subtotal | ₦2,125,000 |
| Customer convenience fee (4%) | ₦85,000 |
| **Customer total** | **₦2,210,000** |

These are configurable reference values, not hardcoded defaults.

---

## 8. Security and Compliance

- Phone verification; optional stronger verification for high-value accounts
- Least-privilege RBAC with organisation isolation
- Encryption in transit (TLS) and at rest
- Malware + file-type checks on all uploaded documents and media
- Private object storage with expiring signed URLs
- Payment tokenisation via licensed provider; zero raw card data stored
- Webhook signature validation and replay protection
- Rate limiting, bot protection, session expiry, device management
- Audit logs: pricing, payout, refund, approval, document, and status changes
- Retention policies: identity docs, PDI evidence, financial records, dispute evidence
- Consent and notice for GPS, photos, videos, WhatsApp/SMS
- Backups, restore testing, incident response, key rotation
- Manual review for suspicious activity, duplicate supplier identities, repeated PDI failures
- **Pre-launch**: obtain Nigerian legal/financial advice on escrow structure, payment licensing, consumer protection, data protection, tax treatment, employment classification, and transport obligations

---

## 9. Delivery Phases

### Phase 0 — Mobilisation & Discovery (1–2 weeks)
**Goal:** Validate operating model before writing production code.
- Interview contractors, machine owners, operators, lowbed providers in target corridors
- Validate rate cards, payment practices, documents, dispatch constraints
- Decide pilot categories, service boundaries, payment provider, messaging channels
- Create risk register, field research log, assumption register
- **Exit gate:** Business owner signs off pilot hypothesis, territory, and supply-acquisition plan

### Phase 1 — Product Requirements & Service Design (2 weeks)
**Goal:** Turn blueprint into engineering-ready specifications.
- Convert blueprint into epics, stories, acceptance criteria, exception cases
- Define all policies: booking, escrow, PDI, dispatch, breakdown, cancellation, dispute, payout
- Design five-step configurator and admin command centre
- Produce low-fidelity flows and clickable prototypes
- **Deliverables:** PRD, service blueprint, user story map, data dictionary, state diagrams, pricing rules catalogue, role/permission matrix, operational SOP draft
- **Exit gate:** Operations, finance, and engineering approve flows and policies

### Phase 2 — Architecture & Technical Foundation (2 weeks)
**Goal:** Working skeleton with zero business logic gaps.
- Select hosting, DB, storage, queue, monitoring, payment, messaging, maps providers
- Establish repositories, environments, CI/CD, secrets management, logging, backup
- Define modular-monolith domain boundaries and API conventions
- Database migrations and seed data strategy
- Authentication, RBAC, audit logging, feature flags
- **Exit gate:** Thin vertical slice can authenticate a user, persist data, emit an audit event, and deploy to test environment

### Phase 3 — Supply & Catalogue Foundation (3–4 weeks)
**Goal:** Operations can onboard verified supply without engineering support.
- Supplier profiles and verification queue
- Machine catalogue: attachments, rate cards, photos, documents
- Operator and lowbed profiles
- Availability blocks and minimum-duration rules
- Site locations, corridors, geocoding, distance calculation
- Admin CRUD and import tools
- **In parallel:** Operations onboards first supply cohort using the product
- **Exit gate:** Operations can onboard and publish verified supply independently

### Phase 4 — Configurator, Availability & Quoting (3–4 weeks)
**Goal:** Correct quote for valid combinations; clear failure for unavailable ones.
- Quote session and five-step configurator
- Availability intersection logic
- Owner-lock rule enforcement
- Dry/wet lease pricing
- Lowbed mobilisation calculation
- PDI add-on selection
- Hold creation, expiry, inventory release
- Itemised quote with rate-card versioning
- **Exit gate:** Test customer produces correct quote; receives clear failure message for unavailable combinations

### Phase 5 — Confirmation, Payment & Booking Orchestration (3–4 weeks)
**Goal:** Sandbox booking progresses quote → confirmed → paid → ledger entry.
- Ping-to-confirm notifications and secure action links
- Booking state machine (all states + transitions)
- Payment provider adapter and webhooks (idempotent)
- Escrow ledger abstraction (internal ledger independent of payment provider)
- Invoice generation
- Payout and refund workflows
- Admin booking board and manual override controls
- **Exit gate:** Sandbox booking runs full flow with idempotent webhook handling

### Phase 6 — PDI, Dispatch & Daily Operations (3–4 weeks)
**Goal:** Operations agent runs a full booking from PDI through daily rental and breakdown.
- PDI checklist and evidence upload (timestamped photo/video)
- Dispatch milestones with SLA timers
- Low-bandwidth daily check-in (offline queue, sync on reconnect)
- Hour-meter evidence
- Breakdown and replacement workflow
- Customer handover acceptance
- **Exit gate:** Operations agent completes a booking from PDI assignment through delivery, active rental, daily check-in, breakdown exception, and completion

### Phase 7 — Dashboards, Reporting & Hardening (2–3 weeks)
**Goal:** Dashboard metrics reconcile to booking and ledger records.
- Fulfilment, trust, operations, and finance dashboards
- GMV and net take-rate reports
- Supplier reliability scorecards
- Reconciliation reports
- Exportable operational reports
- Performance, security, accessibility, and failure-recovery improvements
- **Exit gate:** Finance and operations users can explain all dashboard numbers from underlying records

### Phase 8 — Controlled Pilot (4–6 weeks)
**Goal:** Learn, not volume. Human-assisted for every booking.
- Cap concurrent bookings
- Manually approve every supplier
- Require PDI on high-risk/high-value machines
- Daily payment and payout reconciliation
- Record every exception and manual intervention
- Customer and supplier debriefs after each completed booking
- **Exit gate:** Product, operations, and finance jointly approve scale-up from pilot scorecard

### Phase 9 — Launch & Continuous Improvement (ongoing)
- Gradual corridor and category expansion
- Self-service supplier tools where error rates are acceptable
- Native apps and telematics only when field evidence justifies investment
- Monthly pricing, supplier-quality, and incident reviews
- Feature flags and staged rollouts for all material changes

---

## 10. Team

| Role | Type |
|---|---|
| Product/Business Owner | Full-time |
| Product Manager / Business Analyst | Full-time |
| Technical Lead / Architect | Full-time |
| Full-Stack Engineer × 2 | Full-time |
| Product Designer | Full-time |
| QA / Automation Engineer | Full-time |
| Operations Lead | Full-time |
| Operations Agents × 1–2 | Full-time |
| Finance / Compliance Adviser | Part-time |
| Field Onboarding & PDI Coordinator | Full-time |

---

## 11. Quality Assurance

### Functional Test Scenarios
- Customer quote and booking (all paths)
- Resource overlap and double-booking prevention
- Owner-lock and operator credential rules
- Pricing and fee calculations
- Hold expiry and inventory release
- Payment, webhook, refund, payout transitions
- PDI pass/fail and swap flow
- Dispatch and daily check-in
- Breakdown, dispute, cancellation, replacement

### Non-Functional Tests
- Weak 2G/3G and intermittent connectivity
- Mobile browser compatibility
- Upload interruption and retry
- Concurrent holds on same machine
- Large photo/video processing
- Queue delays and duplicate messages
- Payment provider downtime
- Database backup restoration
- Access-control abuse and tenant isolation
- Load tests: search, quotes, admin dashboard

### 12 Release Scenario Packs
1. Happy-path five-day dry lease
2. Wet lease with estimated fuel consumption
3. Customer-provided operator
4. Owner-locked operator
5. PDI failure before mobilisation
6. Lowbed decline during hold
7. Hold expiry without payment
8. Breakdown on day two
9. Client standby (site readiness issue)
10. Partial payout and dispute
11. Duplicate payment webhook
12. Offline check-in sync after reconnection

---

## 12. Risk Register

| Risk | Impact | Mitigation |
|---|---|---|
| Suppliers book offline after listing | Double booking | Short holds, one-tap confirmations, manual calendar blocks, reconciliation calls |
| Machine quality misrepresented | Failed dispatch, disputes | Verification, PDI, evidence, supplier scorecards, suspension rules |
| Operators underprice and abandon | Service failure | Floor prices, payout visibility, operator confirmation |
| Diesel price changes rapidly | Margin erosion | Effective-dated fuel references, quote expiry, wet-lease review rules |
| Payment/escrow not legally appropriate | Regulatory risk | Obtain local legal/financial advice; use licensed providers and ledger controls |
| Poor network at site | Missing evidence | Offline queue, compressed media, SMS fallback, late-sync review |
| Breakdown responsibility disputed | Dissatisfaction, loss | Contract rules, hour-meter/photos, incident evidence, neutral admin review |
| High manual workload | Slow scale | Measure intervention rate; automate only after patterns are proven |
| Sensitive documents leak | Privacy/reputational harm | Private storage, signed URLs, RBAC, retention and audit controls |
| Weak unit economics | Survival risk | Focus on contractor accounts, recurring projects, service reliability |

---

## 13. North-Star Metrics

- Confirmed bookings dispatched on schedule
- Search-to-booking conversion rate
- Ping-confirmation SLA (target: < 45 minutes)
- Fleet utilisation: active billable days / available days
- PDI pass/fail rate by owner and machine
- Breakdown incident rate per active rental day
- Dispute ratio requiring manual intervention
- GMV, net take rate, average order value, repeat contractor rate

---

## 14. MVP Acceptance Targets (Pilot)

| Target | Value |
|---|---|
| Verified machines | ≥ 20 |
| Verified operators | ≥ 10 |
| Lowbed providers | ≥ 5 |
| PDI technicians | ≥ 3 |
| Completed pilot bookings | ≥ 10 |
| Response time to booking requests | 90% < 15 min during operating hours |
| Dispatches meeting mobilisation window | 80% |
| Bookings with auditable invoice + status history + payout record | 100% |
| Supplier funds released without milestone or approved override | 0 |

---

## 15. Total Timeline Estimate

| Phase | Duration |
|---|---|
| Phase 0: Discovery | 1–2 weeks |
| Phase 1: Requirements | 2 weeks |
| Phase 2: Foundation | 2 weeks |
| Phase 3: Supply & Catalogue | 3–4 weeks |
| Phase 4: Configurator & Quoting | 3–4 weeks |
| Phase 5: Payment & Booking | 3–4 weeks |
| Phase 6: PDI & Dispatch | 3–4 weeks |
| Phase 7: Dashboards & Hardening | 2–3 weeks |
| Phase 8: Controlled Pilot | 4–6 weeks |
| **Total to pilot-ready** | **~6–7 months** |

---

*Source: Abuja Heavy Machinery & Mobilisation Platform — Master Blueprint v1.0 and Founder Financial Model*
