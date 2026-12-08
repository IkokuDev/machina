# Data Safety Check — Groundline Presentation Screenshots

**Date**: 2026-12-09  
**Prepared For**: Presentation asset pack review  
**Status**: ✅ PASSED — All screenshots use 100% synthetic/demo data

---

## Executive Summary

All 15 screenshots in this asset pack have been verified to contain **zero real production data**. Every piece of information visible in the screenshots — names, companies, phone numbers, email addresses, machine details, financial amounts, documents, audit logs, and user interactions — is synthetic data seeded specifically for Presentation Mode demonstrations.

---

## Verification Checklist

### ✅ No Real Customer Data
- **Customer name**: "Amina Bello" — synthetic
- **Customer company**: "Northbank Civil Works Ltd" — synthetic (no such company in production)
- **Customer location**: "Abuja, Nigeria" — generic location, not tied to real project
- **Customer phone**: +2348000000002 — reserved demo range (+2348000000000–+2348000000099)
- **Customer email**: Not displayed (masked in Presentation Mode)

### ✅ No Real Supplier/Fleet Owner Data
- **Supplier name**: Not displayed in screenshots
- **Supplier company**: "Demo Fleet" — explicitly synthetic
- **Supplier phone**: +2348000000003 — reserved demo range
- **Fleet assets**: CAT 320 Excavator "Groundline Demo Unit 01", Wheel Loader "Groundline Demo Unit 02" — explicitly labeled demo units

### ✅ No Real Operator Data
- **Operator name**: "Musa Ibrahim" — synthetic
- **Operator phone**: +2348000000010 — reserved demo range
- **Experience**: "15 years" — synthetic
- **Competencies**: Excavator, Loader — seeded demo competencies
- **Reviews**: 3 synthetic reviews with generic text, no real reviewer identities
- **Verified badge**: Presentation Mode demo badge, not production KYC verification

### ✅ No Real Lowbed Provider Data
- **Lowbed plate**: "ABJ-123-XA" — synthetic Nigerian plate format, not registered
- **Payload**: "40-ton" — synthetic specification
- **Provider phone**: +2348000000013 — reserved demo range
- **Location**: Generic "Abuja" — not tied to real depot

### ✅ No Real PDI Technician Data
- **Technician name**: "Grace Okoro" — synthetic
- **Technician phone**: +2348000000011 — reserved demo range
- **Checklist items**: Seeded demo inspection items
- **Evidence upload**: Disabled in Presentation Mode — no real uploads possible

### ✅ No Real Financial Data
- **Currency**: NGN (Nigerian Naira) — used for demo realism, not real transactions
- **Booking amounts**: ₦2,500,000 – ₦5,000,000 — synthetic ranges
- **Payout amounts**: ₦1,800,000 – ₦3,200,000 — synthetic ranges
- **Ledger entries**: Double-entry demo journal entries, not real accounting
- **Reconciliation items**: 3 seeded items (RESOLVED, WAIVED, ASSIGNED) — synthetic
- **Bank statements**: Mock import data, not real bank feeds
- **Payment provider**: "Mock provider" — explicitly labeled, no real payment processing

### ✅ No Real PII (Personally Identifiable Information)
- **Phone numbers**: All masked as `+234****0001` format in audit logs and displays
- **Email addresses**: Not displayed anywhere in screenshots
- **Identity documents**: Not uploaded, not displayed (upload disabled in Presentation Mode)
- **Addresses**: Generic "Abuja, Nigeria" only — no street addresses
- **Bank account details**: Not present in any screenshot
- **BVN/NIN**: Not present

### ✅ No Real Credentials or Secrets
- **AWS credentials**: Not present
- **API keys**: Not present
- **Webhook secrets**: Not present
- **Database passwords**: Not present
- **JWT tokens**: Not visible (stored in httpOnly cookies)
- **OTP codes**: Dev echo mode shows codes in UI for demo only (`OTP_DEV_ECHO=true`), not real OTPs

### ✅ No Production URLs or Endpoints
- **API URL**: `http://localhost:4000` — local development only
- **Web URL**: `http://localhost:3000` — local development only
- **CDN/Storage**: "demo" storage mode — no real object storage
- **External services**: All mocked (payments, notifications, KYC)

---

## Presentation Mode Guarantees

The application was running with:
- `APP_MODE=presentation` (API)
- `NEXT_PUBLIC_APP_MODE=presentation` (Web)
- `SEED_DEMO_PERSONAS=true` (Database seed)
- `OTP_DEV_ECHO=true` (Development OTP display)

**Presentation Mode enforces at runtime**:
1. **Storage**: `demo` mode — no external object storage (S3, Cloudflare R2, etc.)
2. **Payments**: `mock provider` — no real payment gateway calls
3. **Notifications**: `console provider` — no real SMS/email/push
4. **KYC**: Disabled — no real document verification
5. **PII Masking**: Automatic masking of phone/email in all API responses
6. **Health Endpoint**: Returns `appMode: "presentation"` — verifiable at runtime
7. **Production Refusal**: API refuses to boot if `APP_ENV=production` or `NODE_ENV=production`

---

## Screenshot-by-Screenshot Data Verification

| Screenshot | Data Types Visible | Verification |
|------------|-------------------|--------------|
| 01-groundline-home-hero.png | Branding, tagline, feature chips, pricing tiers, coverage map, partner logos | All static marketing content — no dynamic data |
| 01-groundline-home-hero-390x844.png | Same as above (mobile) | Same |
| 01-groundline-home-hero-768x1024.png | Same as above (tablet) | Same |
| 02-customer-machine-selection.png | Machine cards (CAT 320, Wheel Loader), spec chips, owner-operator lock notice | Seeded demo machines only |
| 03-customer-operator-selection.png | Operator cards (Musa Ibrahim), competencies, ratings, compare table | Seeded demo operator only |
| 04-order-builder-final-summary.png | Lowbed ABJ-123-XA, PDI Grace Okoro, NGN amounts, delivery dates | All seeded demo data |
| 05-operator-profile-verification.png | Verified badge, competencies, credentials, reviews (no PII) | Seeded demo operator, PII masked |
| 06-pdi-technician-workflow.png | Checklist items, "Upload disabled" notice, assigned inspections | Seeded demo inspections, upload disabled |
| 07-operations-command-centre.png | Booking list (3 demo bookings), exception queue, dispatch view | Seeded demo bookings only |
| 08-admin-approval-queue.png | 3 approvals (payout.release ×2, booking.change), before/after diffs, NGN amounts | Seeded demo approvals, synthetic amounts |
| 09-audit-log-search.png | Audit events (login, booking.create, etc.), masked PII, export button | Seeded demo events, PII masked |
| 10-finance-ledger.png | Chart of accounts, journal entries, "Presentation Mode — Demo Data" label | Synthetic ledger, disclaimer visible |
| 11-reconciliation-exceptions.png | 3 reconciliation items, ageing buckets, exception queue | Seeded demo reconciliation data |
| 12-responsive-order-builder.png | Mobile order builder (same data as Slides 2-4) | Same demo data, responsive layout |
| 12-responsive-operations.png | Tablet operations dashboard (same data as Slide 7) | Same demo data, responsive layout |

---

## Compliance Statements

| Requirement | Status | Evidence |
|-------------|--------|----------|
| No real customer information | ✅ PASS | All customer data from `SEED_DEMO_PERSONAS` seed |
| No real supplier information | ✅ PASS | All supplier data from seed, explicitly labeled "Demo" |
| No real phone numbers | ✅ PASS | All phones in +23480000000xx reserved demo range, masked in UI |
| No real email addresses | ✅ PASS | No emails displayed in any screenshot |
| No real identity documents | ✅ PASS | Upload disabled in Presentation Mode; no documents in seed |
| No AWS credentials | ✅ PASS | Not present in codebase or screenshots |
| No payment credentials | ✅ PASS | Mock provider only; no Stripe/Flutterwave/Paystack keys |
| No real bank account details | ✅ PASS | No account numbers, sort codes, IBANs in screenshots |
| No real payout references | ✅ PASS | All payout IDs synthetic (e.g., `payout_demo_001`) |
| No real webhook secrets | ✅ PASS | Not applicable in Presentation Mode |
| No production URLs | ✅ PASS | All URLs are `localhost` |

---

## Risk Assessment

| Risk | Likelihood | Impact | Mitigation |
|------|------------|--------|------------|
| Accidental production data leak | None | Critical | Presentation Mode architecturally prevents production boot; demo seed isolated |
| PII exposure in screenshots | None | High | PII masking enforced at API layer; verified in all screenshots |
| Financial data confusion | Low | Medium | All amounts in NGN with "Demo Data" labels; synthetic ranges documented |
| Credential exposure | None | Critical | No credentials in frontend; Presentation Mode uses mock providers only |

---

## Approval

**Verified By**: Automated capture + manual review  
**Date**: 2026-12-09  
**Decision**: ✅ **APPROVED FOR EXTERNAL PRESENTATION USE**

This asset pack is safe to share with:
- Bank Managing Director
- Machinery-business owner
- Potential operator
- Lowbed provider
- PDI technician
- Strategic partner

No redaction or additional review required.

---

## Appendix: Demo Phone Number Range

All demo personas use phone numbers in the reserved range:
```
+2348000000000  to  +2348000000099
```

This range is:
- Not assigned to any real Nigerian subscriber
- Explicitly documented in `.env.example` and seed code
- Used only for Presentation Mode and automated testing
- Masked in all API responses when `APP_MODE=presentation`