# Secrets & Configuration Guide

All configuration is validated by the zod contract in
[env.ts](file:///home/Sarugami/Documents/ProjectX/apps/api/src/env.ts). The
template lives at [.env.example](file:///home/Sarugami/Documents/ProjectX/.env.example).

## Handling rules

1. **Never commit a real `.env`.** Only `.env.example` is tracked. `.env` is
   git-ignored.
2. **Real secrets live in the deployment secret store** (CI/CD secrets, cloud
   secret manager). They are injected as environment variables at runtime.
3. **Rotate by environment.** Dev, staging and production must never share a
   `JWT_SECRET`, Paystack key, or Twilio credential.
4. **Fail closed.** Missing required secrets stop the process at boot; the app
   never silently falls back to an insecure default in production.

## Secret inventory

| Variable | Secret? | Required when | Notes |
| --- | --- | --- | --- |
| `DATABASE_URL` | yes | always | contains DB password |
| `JWT_SECRET` | yes | always | ≥16 chars; generate `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `PAYSTACK_SECRET_KEY` | yes | `PAYMENTS_PROVIDER=paystack` | server-side API + webhook verification |
| `PAYSTACK_PUBLIC_KEY` | no | `PAYMENTS_PROVIDER=paystack` | client checkout |
| `PAYSTACK_WEBHOOK_SECRET` | yes | if rotated separately | defaults to secret key |
| `TWILIO_ACCOUNT_SID` | yes | `NOTIFICATIONS_PROVIDER=twilio` | |
| `TWILIO_AUTH_TOKEN` | yes | `NOTIFICATIONS_PROVIDER=twilio` | |
| `TWILIO_WHATSAPP_FROM` | no | WhatsApp channel | e.g. `whatsapp:+14155238886` |
| `TWILIO_SMS_FROM` | no | SMS channel | E.164 or Messaging Service SID |

## Non-secret configuration

`APP_ENV`, `NODE_ENV`, `SERVICE_NAME`, `APP_VERSION`, `APP_COMMIT`,
`APP_BUILD_TIME`, `API_HOST`, `API_PORT`, `API_PUBLIC_URL`, `WEB_PUBLIC_URL`,
`CORS_ORIGINS`, `TRUST_PROXY`, `OBJECT_STORAGE_DRIVER`, `UPLOADS_DIR`,
`MAX_UPLOAD_BYTES`, `STORAGE_SIGNED_URL_TTL_SECONDS`, `STORAGE_SCANNER`,
`JWT_EXPIRES_IN`, `OTP_TTL_SECONDS`, `OTP_LENGTH`, `OTP_DEV_ECHO`,
`NOTIFICATIONS_PROVIDER`, `PAYMENTS_PROVIDER`, `GEO_PROVIDER`, `GEO_ROAD_FACTOR`,
`WEBHOOK_MAX_BYTES`, `FINANCE_APPROVAL_THRESHOLD_MINOR`,
`PAYMENT_AMOUNT_TOLERANCE_MINOR`, `JOBS_WORKER_ENABLED`, `JOBS_POLL_INTERVAL_MS`,
`JOBS_CONCURRENCY`, `ANALYTICS_ENABLED`, `METRICS_ENABLED`, `LOG_LEVEL`,
`DOCUMENT_EXPIRY_WARN_DAYS_30`, `DOCUMENT_EXPIRY_WARN_DAYS_14`,
`DOCUMENT_EXPIRY_WARN_DAYS_7`.

`DOCUMENT_EXPIRY_WARN_DAYS_30/14/7` (positive integers, defaults `30`/`14`/`7`)
set the warning windows used by the `sweep.document_expiry` job and the
`document_expiring` operations exception. They control alerting only — they never
suspend a supplier, cancel a booking, or change a financial definition.

## Per-profile templates

Every variable is listed, with profile-specific values, in the tracked templates:

| Profile | Template |
| --- | --- |
| local | [.env.example](file:///home/Sarugami/Documents/ProjectX/.env.example) |
| staging | [.env.staging.example](file:///home/Sarugami/Documents/ProjectX/.env.staging.example) |
| pilot / production | [.env.production.example](file:///home/Sarugami/Documents/ProjectX/.env.production.example) |

See [environment-matrix.md](./environment-matrix.md) for the full profile matrix
and the automated safety proof in
[`env-safety.test.ts`](file:///home/Sarugami/Documents/ProjectX/apps/api/test/unit/env-safety.test.ts).

## Redaction

Structured logs redact `authorization`, `cookie`, `x-api-key`, `set-cookie`,
`password`, `otp`, `token`, `accessToken`, `refreshToken`, `secret`, and
`dataBase64`. Upload payloads are never logged.

## Pre-deploy secret check (run manually)

```bash
# Fails fast if a required secret is missing for the chosen profile.
APP_ENV=production NODE_ENV=production \
  node --import tsx apps/api/src/env.ts && echo "env OK"
```

(Set the production values first; the import performs the same validation the
server does at boot.)
