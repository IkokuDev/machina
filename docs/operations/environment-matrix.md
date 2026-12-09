# Environment Matrix

The platform separates the **deployment profile** (`APP_ENV` = `local | staging |
production`) from the Node runtime mode (`NODE_ENV`), so a staging deployment can
run optimised code while remaining visibly "not live". A third, orthogonal flag
(`APP_MODE` = `standard | presentation`) selects a temporary, explicitly-labelled
demo behaviour and can **never** be combined with production.

Configuration is centralised and validated at startup in
[env.ts](file:///home/Sarugami/Documents/ProjectX/apps/api/src/env.ts). Invalid or
missing configuration makes the process **exit(1)** before serving traffic.

## Profiles

| Setting | local | staging | production |
| --- | --- | --- | --- |
| `APP_ENV` | `local` | `staging` | `production` |
| `NODE_ENV` | `development` | `production` | `production` |
| `APP_MODE` | `standard` (or `presentation`) | `standard` | `standard` only |
| `APP_VERSION` | `0.1.0` | release tag | release tag |
| `APP_COMMIT` | `unknown` | CI commit SHA | CI commit SHA |
| `APP_BUILD_TIME` | unset | CI timestamp | CI timestamp |
| `DATABASE_URL` | embedded PG `:5433/abuja_mvp` | managed Postgres | managed Postgres (HA) |
| `OBJECT_STORAGE_DRIVER` | `local` | `s3` | `s3` |
| `PAYMENTS_PROVIDER` | `mock` | `paystack` (test keys) | `paystack` (live keys) |
| `NOTIFICATIONS_PROVIDER` | `console` | `twilio` (sandbox) | `twilio` (live) |
| `GEO_PROVIDER` | `manual` (offline) | `google` or `mapbox` | `google` or `mapbox` |
| `GEO_ROAD_FACTOR` | `1.3` | tuned | tuned |
| `CHECKIN_LATE_SYNC_HOURS` | `24` | policy-tuned | policy-tuned |
| `SMS_WEBHOOK_SECRET` | unset (SMS webhook disabled) | set (signed) | set (signed) |
| `JOBS_WORKER_ENABLED` | `true` (in-process) | `true` or dedicated worker | dedicated worker process |
| `FINANCE_APPROVAL_THRESHOLD_MINOR` | `50000000` (₦500k) | policy-tuned | policy-tuned |
| `PAYMENT_AMOUNT_TOLERANCE_MINOR` | `0` | `0` | `0` (exact), raise only on provider advice |
| `DOCUMENT_EXPIRY_WARN_DAYS_30/14/7` | `30`/`14`/`7` | policy-tuned | policy-tuned |
| `METRICS_ENABLED` | `true` | `true` | `true` |
| `METRICS_TOKEN` | unset (open `GET /metrics`) | set (scrape bearer) | set (scrape bearer) |
| `ALERT_WEBHOOK_URL` | unset | on-call sink | on-call sink |
| `ALERT_WEBHOOK_SECRET` | unset | set (signs deliveries) | set (signs deliveries) |
| `OTP_DEV_ECHO` | `true` | `false` | `false` |
| `API_PUBLIC_URL` | `http://localhost:4000` | `https://api.staging.<domain>` | `https://api.<domain>` |
| `CORS_ORIGINS` | `http://localhost:3000` | staging web origin | production web origin(s) |
| `TRUST_PROXY` | `true` | LB CIDR/IP list | LB CIDR/IP list (pin to topology) |
| `WEBHOOK_MAX_BYTES` | `65536` | `65536` | `65536` |
| `LOG_LEVEL` | `debug` | `info` | `info` |

## Startup guard rails (fatal in production)

Production refuses to boot when any of these are true:

- `APP_MODE=presentation` (demo mode must never run in production).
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
- `GEO_PROVIDER=google` without `GOOGLE_MAPS_API_KEY`.
- `GEO_PROVIDER=mapbox` without `MAPBOX_ACCESS_TOKEN`.

Provider-credential gaps are **fatal when deployed** (`staging`/`production`) and
**warnings locally**, so day-to-day development stays frictionless.

## Startup guard rails (warnings, never fatal)

Surfaced loudly at boot but never block a pilot:

- `METRICS_TOKEN` unset while deployed and `METRICS_ENABLED=true` — `/metrics` is
  publicly scrappable.
- `ALERT_WEBHOOK_URL` set without `ALERT_WEBHOOK_SECRET` — alert deliveries are
  not signed (Workstream H).
- `SMS_WEBHOOK_SECRET` unset — the inbound SMS check-in webhook (`POST
  /webhooks/sms`) refuses all traffic (HTTP 412) until a secret is configured
  (Workstream J).
- `TRUST_PROXY=true` in production — trusts every hop, so a client can forge its
  own IP and its rate-limit bucket. Pin it to the real load balancer / CIDR set.

See [observability.md](file:///home/Sarugami/Documents/ProjectX/docs/operations/observability.md)
and [offline-and-sms.md](file:///home/Sarugami/Documents/ProjectX/docs/operations/offline-and-sms.md).

## Where each profile's config lives

| Profile | Template | Source of truth |
| --- | --- | --- |
| local | [.env.example](file:///home/Sarugami/Documents/ProjectX/.env.example) | repo-root `.env` (copy from the template; never committed) |
| staging | [.env.staging.example](file:///home/Sarugami/Documents/ProjectX/.env.staging.example) | platform secret store / CI environment |
| production | [.env.production.example](file:///home/Sarugami/Documents/ProjectX/.env.production.example) | platform secret store / orchestration secrets |

The templates are **tracked** (`!.env.*.example` in `.gitignore`); the real `.env`
files are not. `apps/api` loads `.env` via `dotenv-cli` in `dev`/db scripts only;
deployed processes read the process environment directly.

## Presentation / demo mode (`APP_MODE`)

`APP_MODE` is a third flag, orthogonal to `APP_ENV` and `NODE_ENV`:

- `standard` (default) — the real path. A missing variable resolves to `standard`,
  so demo behaviour is **never** enabled implicitly.
- `presentation` — a temporary, clearly-labelled demo mode. When on, the API uses
  synthetic, credential-free adapters for object storage, payments and
  notifications, and the web UI shows a persistent banner, synthetic personas and
  demo-only payment/upload states.

The API **refuses to boot** when `APP_MODE=presentation` is combined with a
production environment (`APP_ENV=production` or `NODE_ENV=production`), and it
surfaces a warning whenever it overrides a live provider selection. The web client
reads the matching `NEXT_PUBLIC_APP_MODE` build variable to render demo-only UI.

See [presentation-mode.md](file:///home/Sarugami/Documents/ProjectX/docs/operations/presentation-mode.md)
for the runbook, the safe example configuration, and how to disable it.

## Organisation workspaces (`org.workspaces`)

Organisation workspaces are gated by the database-driven feature flag
`org.workspaces` (not an environment variable), enforced server-side on
organisation **creation** and **invitation issuing**. Reading historical
organisation-owned records is not gated, so disabling the flag closes new signup
without hiding existing data.

| Environment | `org.workspaces` default |
| --- | --- |
| local | **on** (declared in the flag registry, enabled by the seed) |
| presentation | on — synthetic data only |
| staging | controlled via the admin console |
| production | ships **off-by-default** for new creation; enabled deliberately when ready |

Because it is a flag, no new required environment variable is introduced. See
[organisations.md](file:///home/Sarugami/Documents/ProjectX/docs/operations/organisations.md)
for the full model and
[feature-flags.md](file:///home/Sarugami/Documents/ProjectX/docs/operations/feature-flags.md)
for the flag machinery.

## Build identity

`APP_VERSION`, `APP_COMMIT` and `APP_BUILD_TIME` are stamped by the deploy
pipeline. They surface on `GET /health` (`version`, `commit`, `builtAt`), on
`GET /health/ready`, on the service root `GET /`, and as the `build` block of
`GET /v1/admin/observability`, so a running deploy can be matched to the commit
that was released.

## Automated safety proof

The startup guards are not just documented — they are asserted by
[`apps/api/test/unit/env-safety.test.ts`](file:///home/Sarugami/Documents/ProjectX/apps/api/test/unit/env-safety.test.ts),
which boots `env.ts` in a child process under a controlled environment. It proves
that a mock checkout, the console notification driver, local object storage, dev
OTP echo, a placeholder JWT secret, localhost CORS, a non-HTTPS public URL, and a
missing live-provider credential each make the process **refuse to start**, while
a fully-safe production profile exits 0 and an unpinned `TRUST_PROXY` is only a
warning. It also proves that `APP_MODE=presentation` is refused in production,
boots cleanly in a non-production environment, never treats a missing live
credential as fatal (the providers are ignored), and is never enabled implicitly.
