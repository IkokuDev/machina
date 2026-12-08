# Groundline Presentation Screenshots — Manifest

**Generated**: 2026-12-09  
**Application Mode**: Presentation Mode (`APP_MODE=presentation`, `NEXT_PUBLIC_APP_MODE=presentation`)  
**Viewport (Desktop)**: 1440×900  
**Viewport (Mobile)**: 390×844  
**Viewport (Tablet)**: 768×1024  
**Format**: PNG  
**Data**: 100% synthetic/demo data — no real customer, supplier, or production data

---

## Screenshot Inventory

| # | Filename | Slide | Screen/Route | User Role | State Represented | Synthetic Data Used | Presentation Message | Primary/Backup | Visible Limitations |
|---|----------|-------|--------------|-----------|-------------------|---------------------|----------------------|----------------|---------------------|
| 1 | `01-groundline-home-hero.png` | 1 | `/` (Home) | Anonymous / Public | Hero section with tagline, feature chips, pricing, coverage, partners | Groundline branding, "mobilisation, connected" tagline, demo feature highlights | **Slide 1**: Groundline product identity — one screen that says what Groundline is, who it's for, and the proof points (coverage, pricing, partners) | Primary | Presentation Mode banner visible at top |
| 2 | `01-groundline-home-hero-390x844.png` | 1 (Responsive) | `/` (Home) | Anonymous / Public | Mobile viewport (390×844) | Same as above | **Slide 12**: Responsive product — mobile hero | Backup for Slide 1/12 | Mobile hamburger menu collapsed |
| 3 | `01-groundline-home-hero-768x1024.png` | 1 (Responsive) | `/` (Home) | Anonymous / Public | Tablet viewport (768×1024) | Same as above | **Slide 12**: Responsive product — tablet hero | Backup for Slide 1/12 | Tablet layout |
| 4 | `02-customer-machine-selection.png` | 2 | `/book` (Step 1) | Contractor / Customer (Amina Bello, Northbank Civil Works Ltd) | Step 1: Machine selection with spec chips, owner-operator lock rule | CAT 320 Excavator 20-ton (Groundline Demo Unit 01), 3m³ Wheel Loader, spec chips (weight, bucket, year), owner-operator lock notice | **Slide 2**: Customer creates a mobilisation order — Step 1 Machine selection, spec chips, owner-operator lock rule | Primary | Logged in as demo customer; Presentation Mode banner; demo data only |
| 5 | `03-customer-operator-selection.png` | 3 | `/book` (Step 2) | Contractor / Customer (Amina Bello) | Step 2: Operator selection grid, compare table | Musa Ibrahim (verified, 15 years exp), operator cards with competencies, ratings, equipment access | **Slide 3**: Customer chooses an operator — Step 2 Operator selection grid, compare table | Primary | Operator data from seed; compare modal not shown |
| 6 | `04-order-builder-final-summary.png` | 4 | `/book` (Steps 3-5) | Contractor / Customer (Amina Bello) | Final summary with PersistentOrderSummary, inspection, delivery, final quote | Lowbed ABJ-123-XA (40-ton payload), PDI tech Grace Okoro, NGN amounts, delivery timeline | **Slide 4**: Inspection, delivery, final quote — Steps 3-5 final summary with PersistentOrderSummary | Primary | Shows completed flow; payment step uses mock provider |
| 7 | `05-operator-profile-verification.png` | 5 | `/operators/[id]` | Anonymous / Public (Operator profile view) | Verified badge, competencies, credentials, reviews (NO PII) | Musa Ibrahim — verified badge, excavator/loader competencies, 15 years exp, synthetic reviews, no phone/email shown | **Slide 5**: Operator professional profile — verified badge, competencies, credentials, reviews (NO PII) | Primary | PII masked per Presentation Mode; no real contact info |
| 8 | `06-pdi-technician-workflow.png` | 6 | `/pdi` (PDI Dashboard) | PDI Technician (Grace Okoro) | Checklist, evidence upload disabled in Presentation Mode | Grace Okoro, assigned inspections, checklist items, "Upload disabled in Presentation Mode" notice | **Slide 6**: PDI technician workflow — checklist, evidence upload disabled in Presentation Mode | Primary | Evidence upload shows disabled state; synthetic inspection data |
| 9 | `07-operations-command-centre.png` | 7 | `/ops` (Command Centre) | Platform Super Admin | Exception queue, booking list, dispatch chain, admin controls | 3 bookings (1 PENDING_CONFIRMATION, 2 COMPLETED), dispatch view, admin actions | **Slide 7**: Operations command centre — exception queue, booking list, dispatch chain, admin controls | Primary | Demo bookings from seed; real-time updates simulated |
| 10 | `08-admin-approval-queue.png` | 8 | `/ops/approvals` | Platform Super Admin / Finance Approver | Maker-checker queue, before/after snapshots, synthetic amounts only | 3 approvals: 2× payout.release (₦2,500,000, ₦1,800,000), 1× booking.change; before/after diffs | **Slide 8**: Admin approval queue — maker-checker, before/after snapshots, synthetic amounts only | Primary | Amounts in NGN; no real financial data; approval actions disabled in demo |
| 11 | `09-audit-log-search.png` | 9 | `/ops/audit` | Platform Super Admin / Compliance | Append-only events, masked PII, export functionality | Audit events: login, booking.create, payout.release, approval.decide; PII masked (phone → +234****0001) | **Slide 9**: Audit log and PII protection — append-only events, masked PII, export functionality | Primary | Export button visible; PII masking demonstrated; synthetic event data |
| 12 | `10-finance-ledger.png` | 10 | `/ops/finance/ledger` | Platform Super Admin / Finance | Chart of accounts, ledger entries, Presentation Mode label, disclaimer | Chart of accounts (Assets, Liabilities, Equity, Revenue, Expenses), synthetic journal entries in NGN, "Presentation Mode — Demo Data" label | **Slide 10**: Internal ledger — chart of accounts, ledger disclaimer, Presentation Mode label | Primary | Disclaimer visible; no real accounting data; mock double-entry |
| 13 | `11-reconciliation-exceptions.png` | 11 | `/ops/finance/reconciliation` & `/ops/finance/exceptions` | Platform Super Admin / Finance | Reconciliation dashboard, unmatched items, ageing, waive/resolve | 3 reconciliation items: 1 RESOLVED, 1 WAIVED, 1 ASSIGNED; ageing buckets; exception queue | **Slide 11**: Reconciliation and exceptions — dashboard, unmatched items, ageing, waive/resolve | Primary | Synthetic bank statement import; demo exception resolution flow |
| 14 | `12-responsive-order-builder.png` | 12 (Responsive) | `/book` (Mobile) | Contractor / Customer (Amina Bello) | Mobile order builder (390×844) | Same order flow as Slide 2-4, mobile stacked layout | **Slide 12**: Responsive product — mobile order builder | Primary | Stepper collapses to vertical; touch-friendly controls |
| 15 | `12-responsive-operations.png` | 12 (Responsive) | `/ops` (Tablet) | Platform Super Admin | Tablet operations dashboard (768×1024) | Same command centre as Slide 7, tablet grid layout | **Slide 12**: Responsive product — tablet operations dashboard | Primary | Sidebar collapses; cards reflow for tablet |

---

## Synthetic Data Reference

### Personas (from Prisma seed with `SEED_DEMO_PERSONAS=true`)

| Role | Name | Phone | Company / Details |
|------|------|-------|-------------------|
| Platform Super Admin | (System) | +2348000000001 | Groundline Platform |
| Contractor / Customer | Amina Bello | +2348000000002 | Northbank Civil Works Ltd, Abuja, Nigeria |
| Supplier / Fleet Owner | (Demo) | +2348000000003 | (Demo Fleet) |
| Operator | Musa Ibrahim | +2348000000010 | Verified, 15 years experience, Excavator/Loader competencies |
| Finance Approver | (Demo) | +2348000000012 | Groundline Finance |
| PDI Technician | Grace Okoro | +2348000000011 | PDI Technician, Abuja |
| Lowbed Provider | (Demo) | +2348000000013 | ABJ-123-XA, 40-ton payload |

### Machines (Synthetic)
- **CAT 320 Excavator** — 20-ton, 0.8m³ bucket, 2022, "Groundline Demo Unit 01"
- **Wheel Loader** — 3m³ bucket, 2021, "Groundline Demo Unit 02"

### Lowbed (Synthetic)
- **ABJ-123-XA** — 40-ton payload, Lagos-based

### Financial (All NGN — Nigerian Naira)
- Booking amounts: ₦2,500,000 – ₦5,000,000 range
- Payout amounts: ₦1,800,000 – ₦3,200,000
- All amounts clearly synthetic/demo

---

## File Naming Convention

`<slide-number>-<screen-purpose>-<state>.png`

Examples:
- `01-groundline-home-hero.png` — Slide 1, home screen, hero state
- `04-order-builder-final-summary.png` — Slide 4, order builder, final summary state
- `12-responsive-order-builder.png` — Slide 12, responsive view, order builder

Responsive variants: `<slide-number>-<screen-purpose>-<viewport>.png`
- `01-groundline-home-hero-390x844.png` — Mobile
- `01-groundline-home-hero-768x1024.png` — Tablet

---

## Presentation Mode Indicators (Visible in Screenshots)

All screenshots show one or more of:
- **Top banner**: "Presentation Mode — Demo Data" (from `PresentationModeBanner` component)
- **Inline notices**: "Upload disabled in Presentation Mode", "Mock provider", "Demo data"
- **PII masking**: Phone numbers shown as `+234****0001`
- **Disclaimer text**: "Presentation Mode — Demo Data" on finance screens
- **Health endpoint**: `GET /health` returns `{ "appMode": "presentation", "storage": "demo", "payments": "mock provider", "notifications": "console provider" }`

---

## Capture Method

- **Tool**: Playwright (Chromium) via `capture-screenshots.mjs`
- **Automation**: Full UI navigation with role-based login/logout
- **Seeded Data**: Idempotent Prisma seed (`packages/db/prisma/seed.ts`) with `SEED_DEMO_PERSONAS=true`
- **Environment**: Local development with Presentation Mode enabled
- **No Manual Capture**: All screenshots automated

---

## Usage Notes

- All screenshots are **presentation-ready** — no post-processing needed
- Manifest provides traceability from screenshot → slide → audience message
- Synthetic data is **consistent across all slides** (same personas, machines, amounts)
- No real PII, credentials, production URLs, or customer data in any screenshot
- Safe to share with: Bank MD, machinery-business owner, operator, lowbed provider, PDI technician, strategic partner