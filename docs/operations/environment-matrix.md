# Environment Matrix

The platform separates the **deployment profile** (`APP_ENV` = `local | staging |
production`) from the Node runtime mode (`NODE_ENV`), so a staging deployment can
run optimised code while remaining visibly "not live".

Configuration is centralised and validated at startup in
[env.ts](file:///home/Sarugami/Documents/ProjectX/apps/api/src/env.ts). Invalid or
missing configuration makes the process **exit(1)** before serving traffic.

## Profiles

| Setting | local | staging | production |
| --- | --- | --- | --- |
| `APP_ENV` | `local` | `staging` | `production` |
| `NODE_ENV` | `development` | `production` | `production` |
| `DATABASE_URL` | embedded PG `:5433/abuja_mvp` | managed Postgres | managed Postgres (HA) |
| `OBJECT_STORAGE_DRIVER` | `local` | `s3` | `s3` |
| `PAYMENTS_PROVIDER` | `mock` | `paystack` (test keys) | `paystack` (live keys) |
| `NOTIFICATIONS_PROVIDER` | `console` | `twilio` (sandbox) | `twilio` (live) |
| `JOBS_WORKER_ENABLED` | `true` (in-process) | `true` or dedicated worker | dedicated worker process |
| `FINANCE_APPROVAL_THRESHOLD_MINOR` | `50000000` (₦500k) | policy-tuned | policy-tuned |
| `PAYMENT_AMOUNT_TOLERANCE_MINOR` | `0` | `0` | `0` (exact), raise only on provider advice |
| `OTP_DEV_ECHO` | `true` | `false` | `false` |
| `API_PUBLIC_URL` | `http://localhost:4000` | `https://api.staging.<domain>` | `https://api.<domain>` |
| `CORS_ORIGINS` | `http://localhost:3000` | staging web origin | production web origin(s) |
| `LOG_LEVEL` | `debug` | `info` | `info` |

## Startup guard rails (fatal in production)

Production refuses to boot when any of these are true:

- `JWT_SECRET` matches the placeholder (`/change[-_]?me|please[-_]?use/i`).
- `OTP_DEV_ECHO=true`.
- `CORS_ORIGINS` contains `localhost` / `127.0.0.1`.
- `API_PUBLIC_URL` is not `https://`.
- `PAYMENTS_PROVIDER=mock`.
- `NOTIFICATIONS_PROVIDER=console`.
- `OBJECT_STORAGE_DRIVER=local`.
- `OBJECT_STORAGE_DRIVER=s3` without `S3_BUCKET`.
- `PAYMENTS_PROVIDER=paystack` without `PAYSTACK_SECRET_KEY`.
- `NOTIFICATIONS_PROVIDER=twilio` without `TWILIO_ACCOUNT_SID`/`TWILIO_AUTH_TOKEN`.

Provider-credential gaps are **fatal when deployed** (`staging`/`production`) and
**warnings locally**, so day-to-day development stays frictionless.

## Where each profile's config lives

| Profile | Source of truth |
| --- | --- |
| local | repo-root `.env` (copy from `.env.example`; never committed) |
| staging | platform secret store / CI environment |
| production | platform secret store / orchestration secrets |

`apps/api` loads `.env` via `dotenv-cli` in `dev`/db scripts only; deployed
processes read the process environment directly.
