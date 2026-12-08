# Presentation Mode (temporary demo mode)

Presentation Mode lets the Abuja Heavy Machinery & Mobilisation Platform be
demonstrated end-to-end **without** a live S3 bucket, AWS credentials, real KYC
uploads, live payment charges, or live SMS/WhatsApp/email providers. It is a
development / staging / demo capability only: it never weakens or silently alters
the real production path.

> **Never enable Presentation Mode in production.** The API refuses to start when
> `APP_MODE=presentation` is combined with a production environment
> (`APP_ENV=production` or `NODE_ENV=production`). This is enforced in code and
> asserted by the test suite.

## The flag

| Variable | Where | Allowed values | Default |
| --- | --- | --- | --- |
| `APP_MODE` | API (`apps/api`) | `standard`, `presentation` | `standard` |
| `NEXT_PUBLIC_APP_MODE` | Web (`apps/web`, build-time) | `standard`, `presentation` | `standard` |

`APP_MODE` is deliberately separate from `APP_ENV` (deployment profile) and
`NODE_ENV` (runtime mode). A missing value resolves to `standard`, so
Presentation Mode is **never** enabled implicitly.

## Safe example configuration

```bash
# --- API ---
APP_ENV=local               # local or staging only — never production
NODE_ENV=development
APP_MODE=presentation

# No AWS credentials required in Presentation Mode:
#   S3_BUCKET / S3_ACCESS_KEY_ID / S3_SECRET_ACCESS_KEY can all stay empty.
# No AWS Secrets Manager is used.
# No live Paystack credentials: PAYSTACK_SECRET_KEY can stay empty.
# No live SMS/WhatsApp/email credentials: TWILIO_* can all stay empty.
# PAYMENTS_PROVIDER / NOTIFICATIONS_PROVIDER / OBJECT_STORAGE_DRIVER are ignored
# and forced to their synthetic implementations when Presentation Mode is on.

# The API still needs its ordinary non-provider configuration:
DATABASE_URL=postgresql://abuja:abuja@localhost:5433/abuja_mvp?schema=public
JWT_SECRET=<any value ≥16 chars; a dev value is fine locally>
OTP_DEV_ECHO=true           # so demo personas show their code without a real SMS

# --- Web (build-time) ---
NEXT_PUBLIC_APP_MODE=presentation
```

## What Presentation Mode changes

| Area | Behaviour in Presentation Mode |
| --- | --- |
| Object storage | A synthetic, in-memory adapter (`demo`). No file is written to disk or a bucket; reads return a placeholder; "signed URLs" are `demo://asset/...`. |
| KYC / document uploads | Real file inputs are replaced by a "Demo — uploads disabled" panel. Uploaded bytes are never decoded or stored; a metadata-only record is produced if a record is created. |
| Payments | The mock provider is forced (even if `PAYMENTS_PROVIDER=paystack`). The checkout page reads "Demo payment — no money will be charged." No card is charged and no payout is released. |
| Notifications | The console provider is forced. Messages are logged, never sent. |
| UI | A persistent banner: *"Groundline Presentation Mode — Demo data only. AWS/S3, live KYC uploads, external messaging, and live payments are disabled."* Demo personas and a "Demo dashboard" link appear; upload and payment screens carry demo-only notices. |

## Synthetic demo data

Demo data comes from the existing idempotent seed
(`packages/db/prisma/seed.ts`). It creates synthetic, clearly-named records:
`Demo Machinery Rentals`, `CAT 320 Excavator (20-ton)`, `Musa Ibrahim`
(operator), `Grace Okoro` (PDI technician), a lowbed vehicle `ABJ-123-XA`, and
the `+2348000000xx` synthetic phone numbers. **No real people, phone numbers,
identity numbers, bank details or documents are seeded.**

The base seed provides customer, supplier and platform-staff **logins**. The
operator, lowbed-provider and PDI-technician logins are opt-in:

```bash
SEED_DEMO_PERSONAS=true pnpm db:seed
```

This is **off by default**, so a routine production seed never creates extra demo
logins.

## Running a presentation

```bash
pnpm db:start            # embedded Postgres (local)
pnpm db:migrate:deploy   # apply migrations
SEED_DEMO_PERSONAS=true pnpm db:seed
APP_MODE=presentation NEXT_PUBLIC_APP_MODE=presentation pnpm dev
```

Sign in from `/login` using the **Demo personas** buttons. A customer persona can
run the full order builder (machine → operator → inspection → delivery → final
price), then the demo payment screen. Operations/admin and finance personas open
the command centre; the PDI technician persona opens the inspections workspace.

## Disabling Presentation Mode

1. Unset `APP_MODE` (or set `APP_MODE=standard`) for the API.
2. Unset `NEXT_PUBLIC_APP_MODE` (or set it to `standard`) and rebuild the web app —
   Next.js inlines this value at build time.
3. Restart both processes.

The app returns to its ordinary configuration: `OBJECT_STORAGE_DRIVER`,
`PAYMENTS_PROVIDER` and `NOTIFICATIONS_PROVIDER` are honoured again.

## Returning to the real AWS / S3 / KYC / payment path later

Once the S3 bucket, Secrets Manager and provider credentials exist:

1. Set `APP_ENV=production`, `NODE_ENV=production`.
2. `OBJECT_STORAGE_DRIVER=s3` with `S3_BUCKET`, `S3_REGION`, and credentials from
   the platform secret store (production refuses `local`).
3. `PAYMENTS_PROVIDER=paystack` with `PAYSTACK_SECRET_KEY` / `PAYSTACK_WEBHOOK_SECRET`.
4. `NOTIFICATIONS_PROVIDER=twilio` with the `TWILIO_*` credentials.
5. `API_PUBLIC_URL` / `CORS_ORIGINS` on `https://`, `OTP_DEV_ECHO=false`.
6. Ensure `APP_MODE` is unset/`standard` — production refuses `presentation`.

The startup guard then enforces every real credential, and the existing
production guards behave exactly as before.

## Notes and limitations

- Entity records created during a demo (quotes, bookings, PDI orders) are written
  to `DATABASE_URL`. Run the demo against a local/staging database, never the
  production one.
- Demo verification/credential states are illustrative only and are labelled as
  such in the UI; they are not legal or compliance decisions.
- Payment "failed" is demonstrated on the simulated payment screen; the forced
  mock provider reports success, so the failure copy is presentation guidance
  rather than a charge that can actually fail.
