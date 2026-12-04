# Abuja Heavy Machinery & Mobilisation Platform — Final Pilot Packaging Readiness Report

| Field | Value |
| --- | --- |
| Report version | 1.0.0 |
| Report date | 2026-12-04 |
| Baseline commit (verified) | `ae9c87f82065c6d959a4f12613d35c3f229caefc` |
| Baseline tag | `pilot-baseline-2026-12-02` |
| Canonical guidebook | [`docs/operations/abuja-platform-official-guidebook.md`](./abuja-platform-official-guidebook.md) |
| Scope | Packaging & readiness only — no MVP rebuild, no broad new features |

> This report distinguishes **application (code) readiness** from **AWS/provider-account readiness** and from **human/legal/finance approval**. A green code baseline does not imply the platform is live-KYC-ready; that requires private-storage evidence from the intended deployment environment.

---

## 1. Repository report

| Item | Value |
| --- | --- |
| Branch | `main` |
| HEAD | `ae9c87f82065c6d959a4f12613d35c3f229caefc` |
| Baseline tag | `pilot-baseline-2026-12-02` |
| Working tree | Modified: `apps/api/package.json`, `apps/web/src/app/partners/page.tsx`, `apps/web/src/app/technician/page.tsx`, `package.json`. Untracked: `apps/api/scripts/storage-readiness-check.ts`, `apps/api/test/e2e/kyc-privacy.test.ts`, `docs/operations/abuja-platform-official-guidebook.md`, `docs/operations/abuja-platform-pilot-packaging-readiness-report.md` (this file). |
| Migrations | **15** total; **0 pending** (`pnpm db:migrate:status` → "Database schema is up to date!") |
| Latest migration | `20261203090000_add_technician_credentials` |

Recent relevant commits:

```
ae9c87f fix(operations): add scheduledAt to pdi scheduled notification
1ed56fa feat(technician): add PDI technician onboarding and verification system
bcc2948 feat(web, legal): add platform disclaimer and legal templates
4b935dd feat: add pilot hardening: PDI, expiry alerts, payout guards
3fdcc95 test(pdi-gate): add e2e test for failed pdi inspection blocking shipment
2333eff feat(observability): error tracking, W3C trace context and incident readiness (§7)
2041efd feat(deploy): container images and a gated CD pipeline (§6)
2407981 feat(api): booking-level unit economics report (§5)
```

---

## 2. Changes made

### Backend
- No backend behaviour changed this phase. The onboarding API already supported `assetId` end-to-end (`POST /v1/assets`, supplier/operator/technician document & credential endpoints, `assertAssetReadable`).

### Frontend
- `apps/web/src/app/partners/page.tsx`:
  - Supplier KYC documents and operator credentials now **upload the actual file** (`POST /v1/assets`, kind `DOCUMENT`) and link it by `assetId`, in addition to recording number/expiry. Added `docFile`/`credFile` state, file inputs (camera/gallery/PDF), expiry inputs, "file attached"/"no file" indicators, and selection hints.
  - **Lowbed compliance documents** (scope `LOWBED`: `VEHICLE_REGISTRATION`, `HAULAGE_INSURANCE`) can now be captured in the "Flatbed Trucks" tab — previously there was no interface to record vehicle registration or haulage insurance. Reuses the existing supplier-document endpoint (a lowbed provider already owns a supplier profile); the LOWBED checklist is derived client-side from the supplier's documents.
- `apps/web/src/app/technician/page.tsx`:
  - Technician credentials now **upload the supporting certificate** (`POST /v1/assets`, kind `DOCUMENT`) and link it by `assetId`. Added `credFile` state, a file input, a "file attached"/"no file" indicator.

### Database / migrations
- None. No schema change; migrations remain at 15, 0 pending.

### Object-storage / configuration
- `package.json`: added `"storage:check": "pnpm --filter @abuja/api storage:check"`.
- `apps/api/package.json`: added `"storage:check": "tsx scripts/storage-readiness-check.ts"`.
- `apps/api/scripts/storage-readiness-check.ts`: new disposable-object readiness probe (driver/scanner/reachability/upload/download/signed-URL/url-expiry/cleanup). Never uploads real KYC.

### Tests / test harness
- `apps/api/test/e2e/kyc-privacy.test.ts`: new cross-tenant KYC privacy suite (5 tests).

### Documentation
- `docs/operations/abuja-platform-official-guidebook.md`: canonical guidebook (sections A–P + quality gate).
- This readiness report.

---

## 3. Onboarding readiness matrix (Part 4)

Legend: **✓** usable through the intended interface · **◐** partial · **—** not applicable / not surfaced.

| Participant | Signup | Profile | KYC / docs | Credentials | Service area | Availability |
| --- | --- | --- | --- | --- | --- | --- |
| Machine owner | ✓ (`/signup`, SUPPLIER intent) | ✓ (`/partners` owner tab) | ✓ supplier docs + machine docs/photos, **file upload wired** | — (uses documents) | ◐ primary city only | — (machines carry status/selectability) |
| Operator | ✓ (`/signup`, OPERATOR intent) | ✓ headline/summary/experience/photo | ✓ credential **file upload wired** | ✓ | ✓ multi-select | ✓ (AVAILABLE/BUSY/UNAVAILABLE) + publish |
| Lowbed provider | ✓ (`/signup`, SUPPLIER intent) | ✓ register flatbed (plate/payload/rates) | ✓ **now capturable** (`VEHICLE_REGISTRATION`, `HAULAGE_INSURANCE`) — added this phase | — (uses documents) | — (not surfaced) | — (selectable once VERIFIED) |
| PDI technician | ✓ (`/signup`, PDI_TECHNICIAN intent) | ✓ (`/technician`) | ✓ certification **file upload wired** | ✓ | ✓ multi-select | — (selectable once VERIFIED) |

Notes:
- Signup intents supported: `CUSTOMER`, `SUPPLIER`, `OPERATOR`, `PDI_TECHNICIAN`. There is no distinct "LOWBED" signup intent — a lowbed provider uses the SUPPLIER intent, then adds a flatbed.
- No column is marked ✓ on the strength of an API alone: each ✓ corresponds to a rendered control in the page named.
- Availability for suppliers/technicians is intentionally not a self-service toggle; selectability is driven by verified status and (for operators) an explicit publish action.

---

## 4. KYC and storage readiness

- **Metadata** is stored in PostgreSQL (`ComplianceDocument`, `OperatorCredential`, `TechnicianCredential` — each with `assetId`, expiry, review status, rejection reason).
- **Files** are stored in private object storage via the `StorageProvider` driver (`local` in dev, `s3` in staging/production). A binary is never stored in Postgres.
- **Private files**: all KYC/compliance binaries are `DOCUMENT` assets. `assertAssetReadable` requires sign-in and restricts `DOCUMENT` reads to the uploader and platform staff.
- **Signed URLs**: `createSignedUrl` issues expiring URLs (`STORAGE_SIGNED_URL_TTL_SECONDS`, default 900 s); the local driver mints an HMAC-signed expiring token at `GET /v1/storage/objects/:key`.
- **Cross-tenant prevention**: ownership guards (`assertSupplierAccess`, `requireOwnOperator`, `requireOwnTechnician`, `requireOwnMachine`, `requireOwnLowbed`) plus the asset-readability check. Proven by `apps/api/test/e2e/kyc-privacy.test.ts` (5 tests: customer↛supplier KYC, operator↛operator, technician↛technician, supplier↛supplier, expired-token refusal).
- **Upload gates**: size (`MAX_UPLOAD_BYTES`), MIME allow-list, magic-byte sniff, and the active scanner (`STORAGE_SCANNER=signature`).
- **Audit**: upload/review/rejection/delete actions are written to the audit log.
- **Public profiles** never expose private KYC numbers, addresses, bank details, or unrestricted document URLs.

**Provider actually tested:** the local filesystem driver only. `pnpm storage:check` reported **7 pass / 1 warn / 0 fail**, where the sole warning is `driver local filesystem storage active — fine for development, never for real KYC`. No AWS S3 (or other S3-compatible) bucket was configured or verified in this environment.

**Status (exactly one):**

> **READY FOR SYNTHETIC TEST DOCUMENTS ONLY**

The application code path for private storage, ownership checks, and expiring signed URLs is in place and tested against the local driver. A real-KYC status must not be selected until the private-storage check (`pnpm storage:check`, with `OBJECT_STORAGE_DRIVER=s3`) has succeeded in the intended deployment environment.

---

## 5. Customer journey readiness

Verified by the full E2E suite (85 pass / 0 fail), which includes the directory and order-builder suites.

| Step | Result |
| --- | --- |
| Sign up | ✓ (`CUSTOMER` intent) |
| Start an order | ✓ order builder |
| Select a machine | ✓ |
| See only eligible operators | ✓ (server-side eligibility) |
| Open an operator profile | ✓ `/directory` profile view |
| Select an operator | ✓ |
| Handle owner-locked operators | ✓ |
| Handle customer-provided operators | ✓ |
| See no-match states | ✓ |
| Review inspection / delivery options | ✓ |
| Understand the final price | ✓ (frozen pricing lines) |
| Submit quote/booking preserving the selected operator | ✓ |

Test names and exact pass counts are recorded in the guidebook's `/I` and `/N` sections and in the run log for `pnpm --filter @abuja/api test:e2e`.

---

## 6. Deferrable / test-harness classification

| Item | Evidence | Classification | Pilot impact | Action |
| --- | --- | --- | --- | --- |
| Unit coverage thresholds | 161 unit tests run, no enforced % gate | Safe to defer until after supervised pilot | Low | Track coverage; add gate later |
| More realistic seeded fixtures | Synthetic seed only | Safe to defer | Low | Add richer fixtures as needed |
| Browser/mobile test harness | Node `node:test` E2E; no browser driver | Required during supervised pilot (manual mobile pass) | Medium | Manual mobile review before inviting participants |
| Production-like S3 test environment | Local driver only | Required before collecting real KYC | High | Owner configures staging bucket; run `pnpm storage:check` |
| Additional expiry-field coverage | Expiry captured on docs/credentials; sweep alerts only | Safe to defer | Low | Extend tests post-pilot |
| Object-retention purge automation | Lifecycle rules documented, not automated | Safe to defer | Low | Configure bucket lifecycle |
| Dedicated customer review workstation | Ops pages exist | Required during supervised pilot | Medium | Staff the review queue |
| Pilot date windows / customer allowlists | Not code | Not actually a code task | — | Owner decision |
| Corridor/category controls | Not implemented | Useful but deferrable | Low | Later |
| Multi-replica metrics aggregation | In-process `/metrics` | Useful but deferrable | Low | Later |
| Full tracing export | W3C `traceparent` propagated; no collector | Useful but deferrable | Low | Add collector later |
| Email adapter | Notifications are SMS/WhatsApp only | Useful but deferrable | Low | Add adapter later |

---

## 7. Provider and owner setup checklist

Use the exact environment-variable names from `.env.example`. Enter secrets only in the deployment environment — never in Git, frontend code, or `NEXT_PUBLIC_*`.

**AWS S3 (or S3-compatible) storage**
- `OBJECT_STORAGE_DRIVER=s3`
- `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT` (blank for AWS S3), `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE` (`false` for AWS S3)
- `STORAGE_SIGNED_URL_TTL_SECONDS`, `STORAGE_SCANNER`, `MAX_UPLOAD_BYTES`
- Then run `pnpm storage:check` in the deployment environment.

**Paystack**
- `PAYMENTS_PROVIDER=paystack`, `PAYSTACK_SECRET_KEY`, `PAYSTACK_PUBLIC_KEY`, `PAYSTACK_WEBHOOK_SECRET`, `WEBHOOK_MAX_BYTES`
- Webhook route: `POST /webhooks/paystack` (HMAC-SHA512 `x-paystack-signature`).

**Twilio (WhatsApp + SMS)**
- `NOTIFICATIONS_PROVIDER=twilio`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_WHATSAPP_FROM`, `TWILIO_SMS_FROM`
- Inbound SMS check-in webhook: `POST /webhooks/sms` (HMAC-SHA256 `x-sms-signature`; disabled while `SMS_WEBHOOK_SECRET` is unset).

**Domain / HTTPS**
- `WEB_PUBLIC_URL`, `API_PUBLIC_URL`, `CORS_ORIGINS`, `TRUST_PROXY`.

**Error tracking / alerting / metrics protection**
- `ERROR_TRACKING_WEBHOOK_URL`, `ERROR_TRACKING_SECRET`, `ERROR_TRACKING_MAX_PER_MIN`
- `ALERT_WEBHOOK_URL`, `ALERT_WEBHOOK_SECRET`
- `METRICS_ENABLED`, `METRICS_TOKEN`.

**Deployment secrets**
- `JWT_SECRET`, `DATABASE_URL`, `FINANCE_APPROVAL_THRESHOLD_MINOR`, `PAYMENT_AMOUNT_TOLERANCE_MINOR`.

---

## 8. Onboarding launch checklist

- [ ] Application URL loads over HTTPS.
- [ ] Signup works (all four intents).
- [ ] Participant role selection is understandable.
- [ ] Machine-owner onboarding works (profile, KYC, machines, rates).
- [ ] Operator onboarding works (profile, credentials, experience, publish).
- [ ] Lowbed onboarding works (registration + compliance documents).
- [ ] PDI-technician onboarding works (profile, certification, service areas).
- [ ] Synthetic document upload works (camera/gallery/PDF) and shows "file attached".
- [ ] Operations review works (`/ops/compliance`, `/ops/technicians`).
- [ ] Rejection and resubmission works (replacement preserves audit history).
- [ ] Verified records become selectable; unverified remain hidden/blocked.
- [ ] KYC files are private (signed URLs only).
- [ ] Customer directory works.
- [ ] Order builder works.
- [ ] Final price is understandable.
- [ ] Support/contact process is visible.
- [ ] A human review owner is assigned.

---

## 9. Remaining gaps only

**Blocker before collecting real KYC**
- Private-storage evidence in the intended deployment environment: `OBJECT_STORAGE_DRIVER=s3` with a real private bucket, and a green `pnpm storage:check` (currently only the local driver is verified).

**Blocker before the first real payment**
- Live Paystack credentials + webhook secret configured; human/legal/finance sign-off on merchant-of-record treatment.

**Required during supervised pilot**
- Staffed operations review queue; manual browser/mobile onboarding pass on real devices.

**Useful but deferrable**
- Coverage thresholds, richer fixtures, browser-test harness, retention-purge automation, tracing export, email adapter.

**Human / provider / legal / finance action (not code)**
- AWS/bucket, Paystack, Twilio setup; domain/HTTPS; human KYC review; participant recruitment; legal/finance approval; pilot staffing.

No already-completed functionality is listed as a gap.

---

## 10. Final code-readiness decision

> **READY FOR PARTICIPANT ONBOARDING WITH SYNTHETIC DOCUMENTS**

Distinction:
- **Application (code) readiness:** ready — `pnpm verify` exits 0 (161 unit / 85 e2e / build OK / bundle boot guard PASS), migrations 0 pending, `pnpm smoke` 5/5.
- **AWS / provider-account readiness:** not yet — no S3 bucket configured/verified; only the local storage driver was tested.
- **Human / legal / finance approval:** not in scope of TRAE.

The jump to "READY FOR REAL KYC AFTER SPECIFIC PROVIDER CHECKS" requires the single private-storage check above to pass in the intended environment.

---

## 11. Owner handoff

### 11a. TRAE / code actions remaining
- None blocking. Optional/harness work from §6 (coverage gate, browser-test harness, retention-purge automation, tracing export, email adapter) can be scheduled after the supervised pilot.
- Re-run `pnpm verify` after any further code or documentation change.

### 11b. Owner / operations / provider actions remaining
- **AWS/S3:** create a private bucket, choose region, block public access, enable encryption, set lifecycle rules, create a least-privilege IAM user/role, enter `S3_*` variables server-side, run `pnpm storage:check`.
- **Secrets:** enter `JWT_SECRET`, `DATABASE_URL`, Paystack and Twilio secrets via the deployment environment only.
- **Payment & messaging providers:** Paystack account + approved credentials; Twilio (or selected) account + sender numbers.
- **Domain & HTTPS:** production domain, TLS, `WEB_PUBLIC_URL`/`API_PUBLIC_URL`/`CORS_ORIGINS`.
- **Human review of KYC:** assign reviewers for supplier, operator, lowbed and technician queues.
- **Recruitment & field verification:** invite real machinery-sector participants.
- **Legal & finance decisions:** marketplace/merchant-of-record treatment, contracting structure, payout controls.
- **Pilot staffing & field readiness:** operations coverage, support process, escalation.
