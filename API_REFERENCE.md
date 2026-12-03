# API Reference

Complete endpoint catalog for the Abuja Heavy Machinery & Mobilisation Platform API (Fastify, v1).

**Base URL**: `https://api.abuja-machinery.ng/v1` (production)  
**Auth**: Bearer JWT (access token) — see Identity module for login flow  
**Idempotency**: `Idempotency-Key` header supported on all mutating endpoints  
**Pagination**: Cursor-based (`cursor`, `limit` ≤ 100) on all list endpoints  
**Errors**: Standard RFC 7807 problem details with `code`, `message`, `details`

---

## Module Index

| Module | Base Path | Description |
|--------|-----------|-------------|
| [Identity](#1-identity) | `/auth`, `/me` | OTP login, session, current user |
| [Onboarding](#2-onboarding-self-service) | `/onboarding` | Self-service supply onboarding |
| [Supply & Catalogue](#3-supply--catalogue-admin) | `/supply`, `/catalogue` | Admin supply management + reference data |
| [Directory](#4-directory-public) | `/directory` | Public verified supply directory |
| [Machines](#5-machines-public-search) | `/machines` | Public equipment search |
| [Quotes](#6-quotes) | `/quotes` | 5-step quote configurator |
| [Bookings](#7-bookings) | `/bookings` | Booking orchestration |
| [Operations](#8-operations) | `/bookings/:id/operations` | Field operations (PDI, milestones, check-ins) |
| [Payments](#9-payments) | `/bookings/:id/payment-intent`, `/payouts`, `/refunds` | Escrow, payouts, refunds |
| [Pilot](#10-pilot) | `/pilot` | Controlled pilot configuration |
| [Flags](#11-feature-flags) | `/flags` | Feature flag evaluation |
| [Jobs](#12-background-jobs) | `/jobs` | Job queue inspection |
| [Observability](#13-observability) | `/observability` | Metrics, health, tracing |
| [Audit](#14-audit) | `/audit` | Audit event queries |
| [Admin](#15-admin) | `/admin` | Platform administration |
| [Reporting](#16-reporting) | `/reporting` | Analytics & exports |
| [Health](#17-health) | `/health` | Liveness/readiness probes |
| [Locations](#18-locations) | `/locations` | Cities, service areas, sites |

---

## 1. Identity

### POST `/auth/request-otp`
Request an OTP via SMS.

**Headers**: `Idempotency-Key` (recommended)  
**Body**:
```json
{ "phone": "+2348012345678" }
```
**Rate Limit**: 5/min per IP  
**Response**: `{ "sent": true, "maskedPhone": "+23480****5678" }`

### POST `/auth/verify-otp`
Verify OTP and receive tokens.

**Body**:
```json
{ "phone": "+2348012345678", "otp": "123456" }
```
**Response**:
```json
{
  "accessToken": "eyJ...",
  "refreshToken": "eyJ...",
  "expiresIn": 900,
  "user": { "id": "usr_...", "phoneE164": "+2348012345678", "roles": ["CUSTOMER"] }
}
```

### POST `/auth/refresh`
Refresh access token.

**Body**: `{ "refreshToken": "eyJ..." }`  
**Response**: `{ "accessToken": "...", "expiresIn": 900 }`

### POST `/auth/logout`
Revoke current session. **Auth required**.

**Response**: `{ "ok": true }`

### GET `/me`
Current user profile with roles and organisation memberships. **Auth required**.

**Response**: User object with `organisationIds`, `isPlatformStaff`, `roles[]`

---

## 2. Onboarding (Self-Service)

All endpoints require `onboarding:self` permission (granted to authenticated users).

### Assets

| Method | Path | Description |
|--------|------|-------------|
| POST | `/assets` | Upload photo/document (multipart via base64 JSON) |
| GET | `/assets/:id/url` | Signed download URL (TTL from config) |
| GET | `/assets/:id/content` | Direct content (auth for documents) |
| GET | `/storage/objects/:key` | Local driver signed download |

**Upload Body**:
```json
{
  "fileName": "excavator.jpg",
  "dataBase64": "...",
  "mimeType": "image/jpeg",
  "kind": "PHOTO" | "DOCUMENT"
}
```

### Overview

| Method | Path | Description |
|--------|------|-------------|
| GET | `/onboarding/me` | Full workspace: suppliers, operators, machines, lowbeds + KYC status |
| GET | `/onboarding/requirements?scope=SUPPLIER` | Document requirements for a scope |

### Supplier Profile

| Method | Path | Description |
|--------|------|-------------|
| POST | `/onboarding/supplier` | Create supplier profile |
| POST | `/onboarding/suppliers/:id/documents` | Upload KYC document |
| DELETE | `/onboarding/suppliers/:id/documents/:documentId` | Remove pending document |
| POST | `/onboarding/suppliers/:id/submit` | Submit for verification (requires complete KYC) |

**Create Supplier Body**:
```json
{
  "displayName": "Abuja Heavy Lift Ltd",
  "type": "MACHINE_OWNER" | "LOWBED_OPERATOR" | "OPERATOR_AGENCY" | "PDI_PROVIDER" | "TURNKEY",
  "organisationId": "org_...",
  "primaryCityId": "city_...",
  "notes": "..."
}
```

### Operators

| Method | Path | Description |
|--------|------|-------------|
| POST | `/onboarding/operators` | Create operator profile |
| PATCH | `/onboarding/operators/:id` | Update profile |
| POST | `/onboarding/operators/:id/credentials` | Add credential |
| DELETE | `/onboarding/operators/:id/credentials/:credentialId` | Remove pending credential |
| POST | `/onboarding/operators/:id/submit` | Submit for verification |
| POST | `/onboarding/operators/:id/experience` | Add project experience |
| DELETE | `/onboarding/operators/:id/experience/:experienceId` | Remove experience |
| POST | `/onboarding/operators/:id/publish` | Publish to directory (VERIFIED only) |
| POST | `/onboarding/operators/:id/unpublish` | Unpublish |

**Create Operator Body**:
```json
{
  "supplierProfileId": "sup_...",
  "fullName": "Musa Ibrahim",
  "phone": "+2348012345678",
  "dailyRateMinor": 5000000,
  "classCodes": ["EXC", "BHL"],
  "serviceAreaCodes": ["ABJ-CENTRAL", "ABJ-GWAGWALADA"],
  "photoAssetId": "ast_...",
  "languages": ["en", "ha"],
  "yearsExperience": 8
}
```

### Machines

| Method | Path | Description |
|--------|------|-------------|
| POST | `/onboarding/machines` | List equipment |
| PATCH | `/onboarding/machines/:id` | Update (DRAFT only) |
| POST | `/onboarding/machines/:id/photos` | Add photo |
| DELETE | `/onboarding/machines/:id/photos/:photoId` | Remove photo |
| POST | `/onboarding/machines/:id/submit` | Submit for verification |

**Create Machine Body**:
```json
{
  "supplierProfileId": "sup_...",
  "categoryCode": "EXCAVATOR",
  "classCode": "EXC-20T",
  "title": "CAT 320D 20T Excavator",
  "description": "Well maintained, 2020 model",
  "year": 2020,
  "dailyRateMinor": 15000000,
  "weeklyRateMinor": 90000000,
  "monthlyRateMinor": 300000000,
  "minRentalDays": 1,
  "primaryCityId": "city_...",
  "preferredLowbedVehicleId": "lb_..."
}
```

### Lowbeds

| Method | Path | Description |
|--------|------|-------------|
| POST | `/onboarding/lowbeds` | Register lowbed |
| GET | `/onboarding/lowbeds` | List my lowbeds |

**Create Lowbed Body**:
```json
{
  "supplierProfileId": "sup_...",
  "plateNumber": "ABC-123-XY",
  "payloadTons": 30,
  "primaryCityId": "city_...",
  "baseMinor": 20000000,
  "perKmMinor": 50000,
  "perTonMinor": 10000
}
```

---

## 3. Supply & Catalogue (Admin)

Requires platform/admin permissions (`supplier:manage`, `machine:manage`, etc.).

### Suppliers

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| POST | `/supply/suppliers` | `supplier:manage` | Create supplier profile |
| GET | `/supply/suppliers` | `supplier:read` | List suppliers (paginated) |
| GET | `/supply/suppliers/:id` | `supplier:read` | Get supplier with relations |
| POST | `/supply/suppliers/:id/submit` | `supplier:manage` | Submit for verification |
| POST | `/supply/suppliers/:id/verify` | `supplier:verify` | Verify/reject supplier |
| POST | `/supply/suppliers/:id/documents` | `supplier:manage` | Upload compliance doc |
| PATCH | `/supply/documents/:id` | `supplier:verify` | Review document |
| GET | `/supply/verification-queue` | `supplier:verify` | Filterable verification queue |

### Machines

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| POST | `/supply/machines` | `machine:manage` | Create machine |
| GET | `/supply/machines` | `machine:read` | List machines |
| GET | `/supply/machines/:id` | `machine:read` | Get machine detail |
| PATCH | `/supply/machines/:id` | `machine:manage` | Update machine |
| POST | `/supply/machines/:id/publish` | `machine:manage` | Publish (VERIFIED only) |
| POST | `/supply/machines/:id/rate-cards` | `machine:manage` | Add rate card |
| POST | `/supply/machines/:id/blocks` | `availability:manage` | Add availability block |
| GET | `/supply/machines/:id/blocks` | `availability:read` | List blocks |
| DELETE | `/supply/machines/:id/blocks/:blockId` | `availability:manage` | Remove block |

### Operators (Admin)

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| POST | `/supply/operators` | `operator:manage` | Create operator |
| GET | `/supply/operators` | `operator:read` | List operators |
| PATCH | `/supply/operators/:id` | `operator:manage` | Update operator |
| POST | `/supply/operators/:id/verify` | `supplier:verify` | Verify/reject operator |

### Lowbeds (Admin)

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| POST | `/supply/lowbeds` | `lowbed:manage` | Create lowbed |
| GET | `/supply/lowbeds` | `lowbed:read` | List lowbeds |
| PATCH | `/supply/lowbeds/:id` | `lowbed:manage` | Update lowbed |
| POST | `/supply/lowbeds/:id/blocks` | `availability:manage` | Add block |
| DELETE | `/supply/lowbeds/:id/blocks/:blockId` | `availability:manage` | Remove block |

### Technicians

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| POST | `/supply/technicians` | `technician:manage` | Create technician |
| GET | `/supply/technicians` | `technician:read` | List technicians |

### Catalogue (Reference Data)

| Method | Path | Description |
|--------|------|-------------|
| GET | `/catalogue/categories` | Active categories with classes & specs |
| GET | `/catalogue/attachments` | Active attachment types |
| GET | `/catalogue/document-requirements?scope=MACHINE` | Document requirements by scope |

---

## 4. Directory (Public)

No authentication. Rate limited: 120/min.

| Method | Path | Description |
|--------|------|-------------|
| GET | `/directory/operators` | Verified, published operators (filterable) |
| GET | `/directory/operators/:id` | Customer-safe operator profile |
| GET | `/directory/lowbeds` | Verified lowbeds with rates |

**Operator List Query**: `cityCode`, `categoryCode`, `classCode`, `cursor`, `limit`  
**Lowbed List Query**: `cityCode`, `minPayloadTons`, `cursor`, `limit`

---

## 5. Machines (Public Search)

No authentication. Rate limited: 120/min.

| Method | Path | Description |
|--------|------|-------------|
| GET | `/machines` | Search published machines |
| GET | `/machines/:id` | Machine detail with specs, rates, photos |

**Query**: `cityCode`, `categoryCode`, `classCode`, `serviceAreaCode`, `limit` (≤50), `cursor`

---

## 6. Quotes

### Quote Session

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| POST | `/quotes` | `quote:create` | Create quote session |
| GET | `/quotes` | `quote:read` | List my quotes |
| GET | `/quotes/:id` | `quote:read` | Get quote with pricing |
| PATCH | `/quotes/:id` | `quote:update` | Update quote input |
| GET | `/quotes/:id/availability` | `quote:read` | Check resource availability |
| POST | `/quotes/:id/hold` | `quote:create` | Place availability hold |
| POST | `/quotes/:id/release` | `quote:create` | Release hold |
| GET | `/quotes/mine/active` | `quote:read` | Active quotes with holds |

**Create Quote Body** (5-step configurator):
```json
{
  "cityCode": "ABJ",
  "serviceAreaCode": "ABJ-CENTRAL",
  "siteAddress": "Plot 45, Cadastral Zone A00",
  "startAt": "2026-01-15T08:00:00Z",
  "endAt": "2026-01-20T18:00:00Z",
  "machineCategoryCode": "EXCAVATOR",
  "machineClassCode": "EXC-20T",
  "operatorSource": "PLATFORM" | "CUSTOMER",
  "operatorProfileId": "op_...",  // if PLATFORM
  "customerOperatorJson": { ... },  // if CUSTOMER
  "lowbedVehicleId": "lb_...",
  "technicianProfileId": "tech_...",
  "fuelMode": "DRY" | "WET",
  "includePdi": true,
  "distanceKm": 45,  // manual override
  "distanceSource": "MANUAL" | "ROUTING_API"
}
```

**Response includes**: `pricing` (line items, totals, deposit), `issues` (validation warnings), `hold` (if active)

---

## 7. Bookings

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| POST | `/bookings` | `booking:create` | Create booking from held quote |
| GET | `/bookings` | `booking:read` | List bookings (cursor) |
| GET | `/bookings/:id` | `booking:read` | Booking detail |
| POST | `/bookings/:id/cancel` | `booking:cancel` | Cancel booking |
| POST | `/bookings/:id/override` | `booking:override` | Force transition (platform only) |
| POST | `/bookings/:id/participants/:participantId/confirm` | — | Participant confirms (tokenised) |
| GET | `/bookings/confirm/:token` | — | Public confirmation page |
| POST | `/bookings/confirm/:token` | — | Submit confirmation decision |

**Create Booking Body**:
```json
{
  "quoteId": "qs_...",
  "idempotencyKey": "client-generated-uuid"
}
```

**Participant Confirmation Body**:
```json
{
  "decision": "CONFIRM" | "DECLINE" | "CALLBACK",
  "reason": "Optional reason"
}
```

---

## 8. Operations

All under `/bookings/:bookingId/operations` — requires `operations:read` or `operations:manage`.

### PDI Orders

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| GET | `/pdi` | `operations:read` | List PDI orders |
| POST | `/pdi` | `operations:manage` | Create PDI order |
| GET | `/pdi/:id` | `operations:read` | PDI detail |
| POST | `/pdi/:id/assign` | `operations:manage` | Assign technician |
| POST | `/pdi/:id/accept` | `operations:manage` | Technician accepts |
| POST | `/pdi/:id/submit` | `operations:manage` | Submit report (PASS/FAIL) |
| POST | `/pdi/:id/waive` | `operations:manage` | Waive PDI (auth required) |

### Milestones (12-Step Dispatch Chain)

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| GET | `/milestones` | `operations:read` | List milestones with status |
| POST | `/milestones/:step/complete` | `operations:manage` | Complete step (sequential) |

**Steps**: `BOOKING_CONFIRMED`, `PDI_SCHEDULED`, `PDI_PASSED`, `YARD_RELEASE`, `LOWBED_ASSIGNED`, `LOADING_STARTED`, `MACHINE_DEPARTED`, `MACHINE_ARRIVED`, `MACHINE_UNLOADED`, `OPERATOR_ARRIVED`, `HANDOVER_ACCEPTED`, `RENTAL_ACTIVE`

### Daily Check-ins (Offline-First)

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| POST | `/check-ins` | `operations:manage` | Submit check-in |
| POST | `/check-ins/sync` | `operations:manage` | Batch sync (lateSync flag) |

**Check-in Body**:
```json
{
  "bookingId": "bk_...",
  "date": "2026-01-15",
  "hoursWorked": 8.5,
  "fuelLitres": 120,
  "condition": "OK" | "MINOR_ISSUE" | "BREAKDOWN",
  "notes": "...",
  "photos": ["assetId1", "assetId2"],
  "lateSync": false,
  "sourceChannel": "APP" | "SMS" | "WEBHOOK"
}
```

### SMS Webhook (Public, HMAC-SHA256)

| Method | Path | Description |
|--------|------|-------------|
| POST | `/webhooks/sms` | Twilio inbound SMS → check-in |

**Headers**: `X-Twilio-Signature` (HMAC-SHA256 verified)  
**Rate Limit**: 300/min

### Breakdowns

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| POST | `/breakdowns` | `operations:manage` | Report breakdown |
| GET | `/breakdowns` | `operations:read` | List breakdowns |
| POST | `/breakdowns/:id/resolve` | `operations:manage` | Resolve breakdown |

### Disputes

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| POST | `/disputes` | `operations:manage` | Raise dispute |
| GET | `/disputes` | `operations:read` | List disputes |
| POST | `/disputes/:id/resolve` | `operations:manage` | Resolve dispute |

---

## 9. Payments

### Webhook (Public, HMAC-Verified)

| Method | Path | Description |
|--------|------|-------------|
| POST | `/webhooks/paystack` | Paystack charge.success → enqueue job |

**Rate Limit**: 600/min  
**Idempotency**: `event:reference` key

### Payment Intents

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| POST | `/bookings/:id/payment-intent` | `payment:initiate` | Create intent for booking |
| POST | `/payments/intents/:id/verify` | `payment:initiate` | Verify against provider |

**Create Intent Body**:
```json
{
  "amountMinor": 50000000,
  "currencyCode": "NGN",
  "metadata": { "bookingId": "bk_..." }
}
```

### Ledger & Invoices

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| GET | `/bookings/:id/ledger` | `ledger:read` | Escrow ledger entries |
| GET | `/bookings/:id/invoices` | `payment:read` | Invoices for booking |

### Payouts

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| GET | `/bookings/:id/payouts` | `payout:read` | Booking payouts |
| GET | `/payouts` | `payout:read` | All payouts (filterable) |
| POST | `/payouts/:id/release` | `payout:release` | Release payout |
| POST | `/payouts/:id/approve` | `payout:approve` | **Second approver** (above threshold) |

**Release Body**: `{ "reason": "Milestone RENTAL_ACTIVE reached" }`

### Refunds

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| POST | `/bookings/:id/refunds` | `refund:manage` | Create refund |
| POST | `/refunds/:id/process` | `refund:manage` | Process refund |
| POST | `/refunds/:id/approve` | `refund:approve` | **Second approver** (above threshold) |

**Create Refund Body**:
```json
{ "amountMinor": 25000000, "reason": "Customer cancelled >48h before start" }
```

---

## 10. Pilot (Controlled Pilot)

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| GET | `/pilot/config` | `pilot:read` | Current pilot config |
| PATCH | `/pilot/config` | `pilot:manage` | Update pilot config |
| GET | `/pilot/interventions` | `pilot:read` | List interventions |
| POST | `/pilot/interventions` | `pilot:manage` | Record intervention |

**Config Body**:
```json
{
  "enabled": true,
  "maxConcurrentBookings": 50,
  "requireVerifiedSuppliersOnly": true,
  "forcePdiAboveMinor": 100000000,
  "allowedCityCodes": ["ABJ", "KWL", "GWA"]
}
```

---

## 11. Feature Flags

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| GET | `/flags` | `flags:read` | List all flags |
| GET | `/flags/:key` | `flags:read` | Evaluate flag for context |
| POST | `/flags` | `flags:manage` | Create flag |
| PATCH | `/flags/:key` | `flags:manage` | Update flag |
| POST | `/flags/:key/overrides` | `flags:manage` | Add scoped override |
| DELETE | `/flags/:key/overrides/:overrideId` | `flags:manage` | Remove override |

**Evaluate Query**: `userId`, `organisationId`, `cityCode` — returns `{ enabled: true, variant: "control" }`

---

## 12. Background Jobs

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| GET | `/jobs` | `jobs:read` | List jobs (filterable) |
| GET | `/jobs/:id` | `jobs:read` | Job detail with attempts |
| POST | `/jobs/:id/retry` | `jobs:manage` | Retry failed job |
| POST | `/jobs/:id/cancel` | `jobs:manage` | Cancel pending job |

**List Query**: `status`, `type`, `from`, `to`, `cursor`, `limit`

---

## 13. Observability

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| GET | `/observability/metrics` | `observability:read` | Prometheus metrics |
| GET | `/observability/traces/:traceId` | `observability:read` | Trace detail |
| GET | `/observability/logs` | `observability:read` | Structured logs |

---

## 14. Audit

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| GET | `/audit/events` | `audit:read` | Query audit events |
| GET | `/audit/events/:id` | `audit:read` | Single event |

**Query**: `entityType`, `entityId`, `actorUserId`, `action`, `from`, `to`, `sourceChannel`, `cursor`, `limit`

---

## 15. Admin

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| GET | `/admin/users` | `admin:users:read` | List users |
| POST | `/admin/users` | `admin:users:manage` | Create user |
| PATCH | `/admin/users/:id` | `admin:users:manage` | Update user |
| POST | `/admin/users/:id/roles` | `admin:roles:manage` | Assign roles |
| GET | `/admin/organisations` | `admin:orgs:read` | List organisations |
| POST | `/admin/organisations` | `admin:orgs:manage` | Create organisation |

---

## 16. Reporting

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| GET | `/reporting/bookings` | `reporting:read` | Booking analytics |
| GET | `/reporting/revenue` | `reporting:read` | Revenue breakdown |
| GET | `/reporting/utilisation` | `reporting:read` | Asset utilisation |
| GET | `/reporting/export?format=csv` | `reporting:export` | CSV export |

---

## 17. Health

| Method | Path | Description |
|--------|------|-------------|
| GET | `/health/live` | Liveness probe (no auth) |
| GET | `/health/ready` | Readiness probe (checks DB, queue) |
| GET | `/health` | Full health with dependencies |

---

## 18. Locations

| Method | Path | Description |
|--------|------|-------------|
| GET | `/locations/cities` | Active cities |
| GET | `/locations/cities/:cityCode/areas` | Service areas for city |
| GET | `/locations/sites` | Customer sites (auth) |

---

## Permission Matrix Summary

| Permission | Modules |
|------------|---------|
| `quote:create`, `quote:read`, `quote:update` | Quotes |
| `booking:create`, `booking:read`, `booking:cancel`, `booking:override` | Bookings |
| `operations:read`, `operations:manage` | Operations |
| `payment:initiate`, `ledger:read`, `payment:read` | Payments (read) |
| `payout:read`, `payout:release`, `payout:approve` | Payouts |
| `refund:manage`, `refund:approve` | Refunds |
| `supplier:manage`, `supplier:read`, `supplier:verify` | Supply (suppliers) |
| `machine:manage`, `machine:read` | Supply (machines) |
| `operator:manage`, `operator:read` | Supply (operators) |
| `lowbed:manage`, `lowbed:read` | Supply (lowbeds) |
| `technician:manage`, `technician:read` | Supply (technicians) |
| `availability:manage`, `availability:read` | Availability blocks |
| `onboarding:self` | Self-service onboarding |
| `pilot:read`, `pilot:manage` | Pilot config |
| `flags:read`, `flags:manage` | Feature flags |
| `jobs:read`, `jobs:manage` | Background jobs |
| `observability:read` | Observability |
| `audit:read` | Audit |
| `admin:users:read`, `admin:users:manage`, `admin:roles:manage`, `admin:orgs:read`, `admin:orgs:manage` | Admin |
| `reporting:read`, `reporting:export` | Reporting |

---

## Error Codes

| Code | HTTP | Description |
|------|------|-------------|
| `BAD_REQUEST` | 400 | Validation failed |
| `UNAUTHORIZED` | 401 | Missing/invalid token |
| `FORBIDDEN` | 403 | Insufficient permissions |
| `NOT_FOUND` | 404 | Resource not found |
| `CONFLICT` | 409 | State conflict (e.g., double book) |
| `RATE_LIMITED` | 429 | Too many requests |
| `TRANSITION_ERROR` | 422 | Illegal state transition |
| `INTERNAL_ERROR` | 500 | Unexpected server error |

---

## Versioning & Deprecation

- **Version**: v1 (path-prefixed: `/v1/...`)
- **Breaking changes**: New major version in path (`/v2/...`)
- **Deprecation**: `Sunset` header + 90-day notice
- **Changelog**: `/docs/api-changelog.md`