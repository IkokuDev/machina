# Provider Integration Guide

Brief §3. The pilot depends on four external providers — **payments**
(Paystack), **notifications** (Twilio WhatsApp/SMS), **object storage** (S3-
compatible) and **maps / geospatial** (Google or Mapbox, with an offline
default). Each is reached through a single adapter behind an interface, so the
backend is a deployment decision and never a business-logic change.

This guide records, for every provider: the credentials it needs, how to set it
up in the vendor sandbox, how it fails, how (and whether) failures are retried,
the provider's limits, the cost model to confirm with finance, and the manual
fallback that keeps the pilot running when the vendor is unavailable.

> **Ledger authority.** For payments the *internal* ledger is authoritative. A
> provider reference is attached to a ledger entry and never overwrites
> immutable financial history (brief §3). Reconciliation
> ([finance-hardening.md](file:///home/Sarugami/Documents/ProjectX/docs/operations/finance-hardening.md))
> compares the two and records any discrepancy as an audit event.

## Repeatable sandbox validation

Every adapter is exercised against a **local fake that speaks the same HTTP
contract as the vendor**, so success / failure / timeout / outage / malformed
paths are proven on every run with no credentials and no internet:

```bash
# 15 contract tests: Paystack, Twilio, Google, Mapbox + the storage facade
pnpm --filter @abuja/api test:unit   # includes test/unit/provider-sandbox.test.ts
```

The adapters expose injectable seams for this: `PaystackPaymentProvider`,
`GoogleGeoProvider` and `MapboxGeoProvider` take a `baseUrl` (and the Paystack
adapter a timeout), and `TwilioNotificationProvider` takes an injectable client.
Production wiring is untouched — these are additive constructor parameters.

The suite covers, per provider:

| Provider | Sandbox coverage |
| --- | --- |
| Payments | initialize success/rejection, verify success/failed/pending, refund success/rejection, request **timeout**, **outage** (unreachable), webhook signature valid / missing / tampered / replayed-over-changed-body |
| Notifications | successful send, WhatsApp channel normalisation, provider error surfaced as `FAILED` |
| Maps | geocode success / non-200 → `null`, route success → provider distance, route failure → haversine estimate |
| Storage | private local round-trip, **malware rejection**, **oversize rejection**, missing-object denial |

Behaviours that need a live vendor (a real Paystack test charge, a real Twilio
delivery, a real S3 bucket, a live geocoder key) are listed under **Operator
validation required** below and must be run once against the vendor sandbox
before the pilot opens.

### Environment selection & fail-safe

Provider selection is by environment variable; a *deployed* profile
(`staging`/`production`) **refuses to start** when a selected provider is
missing its credential, and a *local* profile degrades with a warning. See
[environment-matrix.md](file:///home/Sarugami/Documents/ProjectX/docs/operations/environment-matrix.md)
and [secrets-and-configuration.md](file:///home/Sarugami/Documents/ProjectX/docs/operations/secrets-and-configuration.md).

| Provider | Selector | Local default | Deployed requirement |
| --- | --- | --- | --- |
| Payments | `PAYMENTS_PROVIDER` | `mock` | `paystack` + `PAYSTACK_SECRET_KEY` (mock refused in production) |
| Notifications | `NOTIFICATIONS_PROVIDER` | `console` | `twilio` + `TWILIO_ACCOUNT_SID` / `TWILIO_AUTH_TOKEN` (console refused in production) |
| Storage | `OBJECT_STORAGE_DRIVER` | `local` | `s3` + `S3_BUCKET` (local refused in production) |
| Maps | `GEO_PROVIDER` | `manual` | `google` + `GOOGLE_MAPS_API_KEY` or `mapbox` + `MAPBOX_ACCESS_TOKEN` |

## Cross-cutting behaviour

- **Request timeout.** Every live HTTP call carries a 15 s `AbortSignal.timeout`
  so a hung vendor fails fast instead of pinning a request handler or a worker
  slot. The caller then either retries (payments webhook apply — durable queue,
  `maxAttempts=8`) or degrades to a safe estimate (maps).
- **Idempotency.** Payment webhooks are keyed `event:reference` in
  `idempotencyKey`; a duplicate delivery is acknowledged without a second ledger
  posting or payout. Notification redelivery is keyed
  `notification.redeliver:<id>` so a retry sweep cannot double-send.
- **Auditability.** Provider calls that change money or state write an audit
  event (`payment.webhook_received`, `finance.reconciliation_discrepancy`,
  `asset.uploaded`, …) and an analytics event.

## Payments — Paystack

**Adapter** `apps/api/src/integrations/payments/index.ts` (`PaystackPaymentProvider`).
Collections in NGN; `initialize` → checkout URL, `verify`, `refund`, and a
sha512-HMAC `verifyWebhookSignature` over the raw request body.

**Credentials**

| Variable | Purpose |
| --- | --- |
| `PAYMENTS_PROVIDER=paystack` | Select the live adapter |
| `PAYSTACK_SECRET_KEY` | Server-side API key (`sk_test_…` in sandbox, `sk_live_…` live) |
| `PAYSTACK_PUBLIC_KEY` | Not read by the API today; kept for client checkout parity |
| `PAYSTACK_WEBHOOK_SECRET` | Optional; when set, webhooks are verified against it, else against the secret key |

**Sandbox setup**

1. Create a Paystack account and switch the dashboard to **Test mode**.
2. Copy the test **secret key** into the staging/pilot env as `PAYSTACK_SECRET_KEY`.
3. In **Settings → API Keys & Webhooks**, add the webhook URL
   `https://<api-host>/webhooks/paystack`.
4. If the dashboard shows a dedicated webhook signing secret, set
   `PAYSTACK_WEBHOOK_SECRET`; otherwise the secret key is used (the adapter's
   default). Confirm a test `charge.success` is accepted (HTTP 200).
5. Sandbox test cards: Paystack's documented success / declined / insufficient-
   funds cards (see the Paystack test-cards page).

**Failure behaviour.** `initialize` throws on a rejected request (the booking
stays `AWAITING_PAYMENT`; nothing is escrowed). `verify` maps `success` /
`failed` / anything-else→`pending`. `refund` returns `{status:"failed", error}`
rather than throwing. A timeout or outage surfaces as an error to the caller.

**Retry behaviour.** The webhook endpoint returns a fast 200 and enqueues
`payment.webhook_apply` (durable, `maxAttempts=8`, idempotent) — so a crash after
acknowledgement never loses the payment. Duplicate deliveries are dropped by the
idempotency record. `verify` (customer return) is safe to call repeatedly.

**Provider limits.** Paystack enforces its own rate limits and minimum/maximum
transaction amounts; treat 4xx as terminal and 5xx/timeouts as retryable. Confirm
per-merchant limits in the dashboard.

**Cost model (confirm with finance).** Paystack's local NGN collection is a
**percentage + flat fee, capped** for local cards, with a higher percentage for
international cards and for transfers/refunds. Record the exact current rate from
the Paystack pricing page into
[unit-economics](file:///home/Sarugami/Documents/ProjectX/docs/operations/pilot-runbook.md)
(`Payment-processing cost`) before publishing margins — do not hard-code a
number here.

**Manual fallback.** For the pilot, when the provider is unavailable the operator
can take a bank transfer and use the **manual payment review / manual override**
control, recording the transfer reference on the booking; the ledger entry is
posted by staff with an audit event. Mock checkout is refused outside `local`.

## Notifications — Twilio (WhatsApp + SMS)

**Adapter** `apps/api/src/integrations/notifications/index.ts`
(`TwilioNotificationProvider`). Channels `SMS`, `WHATSAPP`, `EMAIL`. Every
message is persisted as a `Notification` row (status `QUEUED`→`SENT`/`FAILED`),
which is the audit trail and the retry source.

**Credentials**

| Variable | Purpose |
| --- | --- |
| `NOTIFICATIONS_PROVIDER=twilio` | Select the live adapter |
| `TWILIO_ACCOUNT_SID` / `TWILIO_AUTH_TOKEN` | Twilio account credentials |
| `TWILIO_SMS_FROM` | SMS sender (E.164 or Messaging Service SID) |
| `TWILIO_WHATSAPP_FROM` | WhatsApp sender (e.g. `whatsapp:+14155238886`) |

**Sandbox setup**

1. Create a Twilio account; the console shows a **test/sandbox** SID + auth token
   and a **WhatsApp sandbox** number.
2. Set the four variables above. Join the WhatsApp sandbox from the test handset.
3. Send a test message via a booking confirmation flow (or the Twilio console) and
   confirm the `Notification` row reaches `SENT`.

**Message catalogue.** Implemented templates: `otp.login`, `supplier.confirm`,
`booking.confirmed`, `booking.confirm.reminder`, `pdi.scheduled`,
`check_in.sms_reply`. **Gaps to close before the pilot** (tracked): payment
update, payout notification, dispatch update, breakdown escalation, failed
delivery — each should be added as a template key and dispatched at its state
transition.

**Failure behaviour.** `send` never throws — a provider error or a missing
sender for the channel returns `{status:"FAILED", error}`, and the
`Notification` row is marked `FAILED` with `failureReason`.

**Retry behaviour.** `sweep.notification_retry` (every 2 min) queues
`notification.redeliver` for `FAILED` notifications created in the last 24 h,
keyed for at-most-once redelivery; a successful redelivery flips the row to
`SENT`.

**Provider limits.** Twilio applies per-account and per-number throughput /
rate limits; SMS is billed **per message segment** (long bodies split).
Localisation and sender-ID rules apply per country.

**Cost model (confirm with finance).** Twilio SMS and WhatsApp are billed **per
message** (WhatsApp per conversation/template), with a country-specific rate.
Record the per-message rate and expected monthly volume as `Messaging cost` in
the unit-economics report; confirm against the Twilio pricing page.

**Manual fallback.** The team can phone/WhatsApp parties directly; the platform's
`Notification` row and booking timeline still record the event. For inbound
check-in, the SMS webhook (`SMS_WEBHOOK_SECRET`) provides a low-bandwidth path
([offline-and-sms.md](file:///home/Sarugami/Documents/ProjectX/docs/operations/offline-and-sms.md)).

## Object storage — S3-compatible

**Adapter** `apps/api/src/lib/objectstore/*` — a facade over `local` (dev) and
`s3` (staging/pilot) drivers. Full detail in
[object-storage.md](file:///home/Sarugami/Documents/ProjectX/docs/operations/object-storage.md).

**Credentials**

| Variable | Purpose |
| --- | --- |
| `OBJECT_STORAGE_DRIVER=s3` | Select the bucket backend |
| `S3_BUCKET` | Bucket name (required) |
| `S3_REGION` | `auto` for R2; the bucket region for AWS |
| `S3_ENDPOINT` | Custom endpoint for R2/MinIO (omit for AWS) |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | Credentials, or omit to use an instance role |
| `S3_FORCE_PATH_STYLE` | `true` for R2/MinIO, `false` for AWS |

**Sandbox setup.** Create a private bucket (AWS S3, Cloudflare R2 or MinIO).
Set the variables above; `GET /health/ready` runs a `HeadBucket` probe and
reports `storage: up`. Presigned URLs must open from a browser (private bucket:
no public-read policy).

**Failure behaviour.** `persistUpload` validates size/type/magic-bytes and scans
for malware **before** writing; an infected or mislabelled file is rejected and
never stored. A bucket outage fails the upload request (the asset is not
recorded).

**Retry behaviour.** Uploads are client-retried (a partially-written object is
never referenced, because the `Asset` row is only created after a successful
put). There is no server-side re-upload job; a failed upload simply has no asset.

**Provider limits.** Bucket/object size and request-rate limits apply; a large
PDI video upload is bounded by `MAX_UPLOAD_BYTES`. Signed-URL lifetime is
`STORAGE_SIGNED_URL_TTL_SECONDS` (default 900 s).

**Cost model (confirm with finance).** Object storage is billed on **storage
GB-month + egress + request count**. Media-heavy PDI video dominates. Record as
`Storage/media cost`; confirm against the chosen vendor's pricing page.

**Manual fallback.** A KYC/PDI document can be collected out-of-band and attached
later; the workflow still records the verification decision and reviewer identity.

**Operator validation required.** The `s3` driver is **not exercised against a
live bucket** in development. Before staging: confirm `HeadBucket`, a real upload
round-trip, and browser-openable presigned URLs.

## Maps / geospatial — Google or Mapbox (offline default)

**Adapter** `apps/api/src/lib/geo/provider.ts` (`ManualGeoProvider`,
`GoogleGeoProvider`, `MapboxGeoProvider`). The `manual` driver is fully offline
(a database gazetteer + haversine × road factor) and is the default — the pilot
needs **no map key**. Full detail in
[geospatial.md](file:///home/Sarugami/Documents/ProjectX/docs/operations/geospatial.md).

**Credentials**

| Variable | Purpose |
| --- | --- |
| `GEO_PROVIDER` | `manual` (default) \| `google` \| `mapbox` |
| `GOOGLE_MAPS_API_KEY` | Required when `GEO_PROVIDER=google` (fatal when deployed) |
| `MAPBOX_ACCESS_TOKEN` | Required when `GEO_PROVIDER=mapbox` (fatal when deployed) |
| `GEO_ROAD_FACTOR` | Straight-line → road-distance scale (default 1.3) |

**Sandbox setup.** For a live driver, create a key with **Geocoding API +
Distance Matrix** (Google) or **Geocoding v5 + Directions v5** (Mapbox) enabled,
restrict it to the server, and set the variable. The manual driver is the
sandbox-safe default and is what the pilot should run unless a key is provided.

**Failure behaviour.** A geocode that returns non-200, no result, or times out
returns `null` — the caller then expects a **manual site pin / distance
override** (stamped `DistanceSource.MANUAL`). Routing always has a result: the
provider distance on success, the haversine estimate on failure
(`source: "haversine"`). A missing key silently degrades to the manual driver.

**Retry behaviour.** No retry — a failed geocode degrades to the manual override
path immediately so a quote is never blocked.

**Provider limits.** Both vendors meter geocoding/route requests under a free
tier then bill per request; QPS limits apply. Confirm current quotas and pricing.

**Cost model (confirm with finance).** Per geocode / per route element, after the
free tier. Record under `Field coordination cost estimate` if it is material to
the pilot; the manual driver costs nothing.

**Manual fallback.** The operator pins the site coordinates and, where needed,
enters an override distance; the quote records `distanceSource=MANUAL`. This is
the primary pilot path and needs no vendor.

## Credential & fallback summary

| Provider | Required live credentials | Live validation status | Manual fallback |
| --- | --- | --- | --- |
| Paystack | `PAYSTACK_SECRET_KEY` (+ optional webhook secret) | Sandbox contract tested; live test charge pending | Bank transfer + manual payment review |
| Twilio | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_SMS_FROM`, `TWILIO_WHATSAPP_FROM` | Sandbox contract tested; live send pending | Direct phone/WhatsApp, recorded on the timeline |
| S3 | `S3_BUCKET` (+ region/keys or instance role) | Contract tested (local driver); **live bucket pending** | Out-of-band document collection |
| Google / Mapbox | `GOOGLE_MAPS_API_KEY` / `MAPBOX_ACCESS_TOKEN` | Sandbox contract tested; live key pending | Manual site pin + distance override |
