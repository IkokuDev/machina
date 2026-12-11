# Deployment & Operations Runbook

## 1. Local development

```bash
pnpm install                       # link workspaces
cp .env.example .env               # then edit if needed
pnpm generate                      # Prisma client
pnpm db:start                      # boot embedded Postgres (:5433)
pnpm db:migrate                    # apply migrations (dev)
pnpm db:seed                       # deterministic Abuja pilot data
pnpm dev:api                       # API on :4000
pnpm dev:web                       # web on :3000
```

Health check: `curl -s localhost:4000/health/ready | jq`.

## 2. Build

```bash
pnpm build        # API (tsup) → apps/api/dist; Web (Next.js) → apps/web/.next
pnpm typecheck    # all packages
pnpm test         # unit + e2e
```

Container images (Workstream G / §6):

```bash
docker build -f apps/api/Dockerfile -t abuja-api .
docker build -f apps/web/Dockerfile \
  --build-arg NEXT_PUBLIC_API_URL=https://api.example.com -t abuja-web .
```

Each image is built on a `pnpm deploy --prod` bundle, so the runtime carries the
compiled `dist/` (or `.next/`) and production `node_modules` only. The API image
also contains `dist/worker.js`, so a dedicated worker is
`command: ["node", "dist/worker.js"]` on the same image.

> **Prisma in the image.** The generated client is CommonJS and is kept *external*
> to the ESM bundle (`apps/api/tsup.config.ts`). The Dockerfile therefore copies
> the generated `.prisma` directory into the deployed store entry; without it the
> container throws `@prisma/client did not initialize yet` at boot.

## 3. Database migrations

| Action | Command |
| --- | --- |
| Create (dev) | `pnpm --filter @abuja/db migrate` (`prisma migrate dev`) |
| Apply (staging/prod) | `pnpm --filter @abuja/db migrate:deploy` (`prisma migrate deploy`) |
| Rollback | restore from the pre-deploy snapshot (see `backup-and-restore.md`) — migrations are forward-only |

**Rule:** never run `migrate dev` against staging/production. `migrate dev` may
reset data. Deployments use `migrate:deploy` against a snapshot taken first.

## 4. Release procedure

Automated by [.github/workflows/cd.yml](file:///home/Sarugami/Documents/ProjectX/.github/workflows/cd.yml)
(Workstream G / §6): after CI passes on `main`, images are built and pushed, staging
is rolled out and smoke-tested automatically, and production **waits for a human
approval** on the `production` GitHub environment. The steps below are the same
sequence run by hand.

1. Take a database snapshot (see `backup-and-restore.md`).
2. Deploy to **staging**; run `migrate:deploy`; run smoke checks:
   - `GET /health` → `status: ok`
   - `GET /health/ready` → all components `up` (mock/console shows `degraded` only in non-prod)
   - OTP login round-trip.
3. Run the e2e suite against staging.
4. Promote the **same image tag** to **production** behind a feature flag where the
   change is risky.
5. Watch `/health/ready`, error logs and (Workstream H) alerts for 30 minutes.
6. If unhealthy, **roll back**: redeploy the previous artefact; the database
   snapshot handles schema.

## 5. Rollback

- **Application:** redeploy the previous build artefact.
- **Configuration:** revert the secret/env change.
- **Database:** restore the pre-deploy snapshot if a migration is at fault.
- **Feature-level:** disable the flag (per Workstream I) — preferred for risky
  releases.

## 6. Graceful shutdown

`apps/api/src/server.ts` handles `SIGINT`/`SIGTERM` and unhandled rejections/
exceptions: in-flight requests drain, the Prisma client disconnects, then the
process exits. Allow ≥30s termination grace in the orchestrator.

## 7. Smoke-test script (post-deploy)

```bash
BASE=https://api.<env>.<domain>
curl -sf $BASE/health            | jq .status
curl -sf $BASE/health/ready      | jq .components
curl -sf $BASE/                  | jq .service
```

## 8. Observability & alerting (Workstream H)

Full reference: [observability.md](file:///home/Sarugami/Documents/ProjectX/docs/operations/observability.md).

- **Scrape endpoint:** `GET /metrics` (Prometheus text). In staging/production set
  `METRICS_TOKEN` and scrape with `Authorization: Bearer <token>`; the endpoint is
  open when the token is unset (warned at boot).
- **Operator board:** `GET /v1/admin/observability` and the `/ops/observability`
  console — a severity-scored view (queue depth, dead-letters, HTTP error rate,
  upload/webhook reject rates, p95 latency, job failure rate).
- **Alerting:** the recurring `alerts.evaluate` job scores the board every 5 min
  and, on any critical signal, writes the `observability.alert_fired` audit event
  and POSTs to `ALERT_WEBHOOK_URL` with an `x-alert-signature` HMAC-SHA256 header
  (`ALERT_WEBHOOK_SECRET`). No sink configured → nothing is dispatched (boot warn).
- **Per-process counters:** metrics are in-memory per replica. A multi-replica
  deployment must scrape **every** replica and aggregate; a single scrape sees
  one process only.
- **Smoke check:** `curl -sf $BASE/metrics | grep '^abuja_' | head`.

## 9. Common failures

| Symptom | Likely cause | Action |
| --- | --- | --- |
| Process exits at boot with "Environment configuration refused to start" | placeholder secret / mock provider / localhost CORS in prod | fix the listed item; redeploy |
| `/health/ready` → `database: down` | DB unreachable / bad `DATABASE_URL` | verify connectivity + credentials |
| `/health/ready` → `storage: down` | uploads volume unwritable (`local`) or bucket unreachable/`S3_BUCKET` wrong (`s3`) | fix mount/permissions, or verify bucket/credentials |
| `503` on ready | a dependency down | do not shift traffic until green |

---

# Hosted deployment (GitHub → Vercel + Render + Neon + S3)

Target topology:

```
GitHub main
   ↓
Vercel: Next.js web
   ↓
Render: Fastify API  ──┐
   ↓                   ├─→ Neon: PostgreSQL
Render: worker (opt.) ─┘
   ↓
Amazon S3: private objects
```

Everything below can be done from the repository and the provider dashboards.
**No credential is ever pasted into chat, committed to Git, or written into a
doc.** Placeholders in angle brackets are the values you create yourself.

## 10. Two supported hosted modes

Choose one before you start; the variables differ.

| | **Hosted production-style** | **Presentation / demo** |
| --- | --- | --- |
| Profile | `NODE_ENV=production`, `APP_ENV=production`, `APP_MODE=standard` | `NODE_ENV=development`, `APP_ENV=local`, `APP_MODE=presentation` |
| Payments / notifications | Live providers **required** (fail-closed) | Synthetic / console (no creds) |
| Object storage | `OBJECT_STORAGE_DRIVER=s3` (real JWT/KYC uploads) | Synthetic (external storage disabled) |
| KYC uploads | Real | Disabled |
| Async jobs | Run the worker | Optional; if absent, list the unavailable features |
| Real customer money | Possible | **Never** |

`APP_MODE=presentation` is refused by the API whenever `APP_ENV=production` or
`NODE_ENV=production`, so a demo can never be mistaken for the live path. See
[presentation-mode.md](file:///home/Sarugami/Documents/ProjectX/docs/operations/presentation-mode.md).

## 11. Provider credential matrix

Enter each value **only** in the dashboard named. Anything marked *server-only*
must never appear in a `NEXT_PUBLIC_*` variable or in the browser bundle.

| Variable | Entered where | Required when | Secret? | Source |
| --- | --- | --- | --- | --- |
| `DATABASE_URL` | Render → API (+ worker) | Always (hosted) | **Yes** | Neon **Connect** modal (pooled) |
| `S3_BUCKET` | Render → API (+ worker) | `OBJECT_STORAGE_DRIVER=s3` | No (private infra detail) | AWS S3 console |
| `S3_REGION` | Render → API (+ worker) | `OBJECT_STORAGE_DRIVER=s3` | No | AWS S3 console (bucket region) |
| `S3_ACCESS_KEY_ID` | Render → API (+ worker) | `OBJECT_STORAGE_DRIVER=s3` (unless ambient role) | Sensitive | AWS IAM |
| `S3_SECRET_ACCESS_KEY` | Render → API (+ worker) | `OBJECT_STORAGE_DRIVER=s3` (unless ambient role) | **Yes** | AWS IAM |
| `NEXT_PUBLIC_API_URL` | Vercel | Hosted frontend | No (public) | The Render API URL |
| `JWT_SECRET` | Render → API (+ worker) | Hosted auth | **Yes** | Generated privately (see §12 step 7) |
| `PAYSTACK_SECRET_KEY` / `PAYSTACK_PUBLIC_KEY` / `PAYSTACK_WEBHOOK_SECRET` | Render → API | `PAYMENTS_PROVIDER=paystack` (live payments) | **Yes** | Paystack dashboard |
| `TWILIO_ACCOUNT_SID` / `TWILIO_AUTH_TOKEN` / `TWILIO_*_FROM` | Render → API | `NOTIFICATIONS_PROVIDER=twilio` (live messaging) | **Yes** | Twilio console |
| `GOOGLE_MAPS_API_KEY` | Render → API | `GEO_PROVIDER=google` | **Yes** | Google Cloud console |
| `METRICS_TOKEN` | Render → API | Recommended when deployed | **Yes** | Generated privately |
| `SMS_WEBHOOK_SECRET` | Render → API | Low-bandwidth SMS check-in | **Yes** | Generated privately |
| `ALERT_WEBHOOK_SECRET` / `ERROR_TRACKING_SECRET` | Render → API | Alert / error sinks enabled | **Yes** | Generated privately |

> `render.yaml` declares the shape of the API and worker services and marks every
> secret `sync: false`, so **Render prompts you for each value** and keeps it out
> of Git. A Blueprint file alone does not deploy anything.

## 12. Account & dashboard runbook (do these in order)

1. **Choose a mode.** Use §10. If you are only demoing, use *Presentation* and
   skip the S3, payments and notifications steps; you still need Neon + Vercel.
2. **Create the Neon project.** In the Neon console create a project in the
   region closest to your Render region. Open **Connect**, choose the **pooled**
   connection string, and copy it — this is `DATABASE_URL`. Keep the password
   private. Do **not** put it in Vercel.
3. **Create the S3 bucket.** AWS S3 → *Create bucket*. Name it (e.g.
   `<your-org>-groundline-prod`), pick the same region you will enter as
   `S3_REGION`. This is `S3_BUCKET`.
4. **Keep the bucket private.** Leave *Block all public access* **on**. Do not add
   a public bucket policy. The API only ever serves objects through short-lived
   presigned URLs.
5. **Enable object ownership, versioning and encryption.** Set *Object Ownership*
   to **Bucket owner enforced** (ACLs disabled), turn **Versioning** on, and set
   default encryption to **SSE-S3 (AES-256)**. Versioning protects against
   accidental overwrite/delete; encryption is at-rest by default with SSE-S3.
6. **Create a least-privilege IAM identity.** IAM → *Users* (or an IAM role).
   Attach a policy scoped to this bucket only — `s3:PutObject`, `s3:GetObject`,
   `s3:DeleteObject`, `s3:ListBucket` on `arn:aws:s3:::<bucket>` and
   `arn:aws:s3:::<bucket>/*`. Do **not** grant `s3:*` on `*`.
7. **Create access keys for that identity.** In IAM → the user → *Security
   credentials* → *Create access key* (Application/CLI). Copy the **access key
   id** (`S3_ACCESS_KEY_ID`) and **secret access key** (`S3_SECRET_ACCESS_KEY`).
   Also generate `JWT_SECRET` privately:
   `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`.
8. **Enter AWS + Neon values in Render.** When the API service is created from
   `render.yaml` (step 10), Render prompts for the `sync: false` variables. Paste
   `DATABASE_URL`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`,
   `S3_SECRET_ACCESS_KEY`. Never paste them anywhere else.
9. **Enter API secrets in Render.** Paste `JWT_SECRET`, `API_PUBLIC_URL`
   (`https://<api-service>.onrender.com`), `WEB_PUBLIC_URL` and `CORS_ORIGINS`
   (the exact Vercel origin, `https://<project>.vercel.app`) — see §15. If the
   mode is production, also paste the Paystack / Twilio / Google keys.
10. **Create the Render API service.** Render → *New* → *Blueprint* → point at
    this repository and the branch. Render reads `render.yaml` and creates
    `groundline-api`.
11. **Select the monorepo root directory.** The services use `rootDir: .` (the
    repository root) so the pnpm workspace resolves; commands are run with
    pnpm filters from the root.
12. **Use the verified build and start commands.** Build:
    `corepack enable && pnpm install --frozen-lockfile && pnpm generate && pnpm --filter @abuja/api build`.
    Start: `pnpm --filter @abuja/api start` (`node dist/server.js`, no watcher).
    Render injects `PORT`; the API binds it on `0.0.0.0`.
13. **Configure the health check.** `healthCheckPath: /health` (unauthenticated
    liveness). Use `/health/ready` for dependency readiness in smoke tests.
14. **Configure the worker — or disable it.** For production, deploy the
    `groundline-worker` service (`pnpm --filter @abuja/api start:worker`) and keep
    `JOBS_WORKER_ENABLED=false` on the API. For presentation, delete the worker
    service and set `JOBS_WORKER_ENABLED=true` on the API (in-process worker), or
    set it `false` and accept the unavailable async features (§14). See §14.
15. **Configure Vercel.** Import the repo, set the **root directory** to
    `apps/web`, and add one environment variable: `NEXT_PUBLIC_API_URL=https://<api-service>.onrender.com`.
    Nothing else (no `DATABASE_URL`, no keys). See §15.
16. **Run migrations.** From a machine with the production `DATABASE_URL`
    (or the Render shell): `pnpm db:migrate:status` then
    `pnpm db:migrate:deploy`. Never run `pnpm db:migrate` (dev) or any reset
    against the hosted database. See §13/§16.
17. **Seed reference data.** `pnpm db:seed` (reference/roles only by default;
    demo personas are opt-in via `SEED_DEMO_PERSONAS=true`). Seed is idempotent.
18. **Test S3.** With the `S3_*` variables set: `pnpm storage:check` then
    `pnpm storage:check --write-test-object`. See
    [object-storage.md](file:///home/Sarugami/Documents/ProjectX/docs/operations/object-storage.md).
19. **Test the API.** `curl -sf https://<api-service>.onrender.com/health | jq`
    → `status: ok`; then `/health/ready` → `status: ready`; then an OTP login
    round-trip.
20. **Test the web app.** Open the Vercel URL; confirm the app reaches the API
    (no "API unavailable" banner) and that presentation banners show only in
    presentation mode.
21. **Merge the feature branch into `main`.** Only after the checks above pass.
    Render/Vercel auto-deploy from `main` if you enabled auto-deploy.
22. **Rotate or revoke credentials.** To rotate: create a new IAM access key,
    update `S3_ACCESS_KEY_ID`/`S3_SECRET_ACCESS_KEY` in Render, redeploy, then
    delete the old key. To revoke a leak: delete the IAM key and rotate
    `JWT_SECRET` (invalidates sessions) and any provider secret, then redeploy.
    To change the DB password, rotate in Neon and update `DATABASE_URL`.
23. **Troubleshoot.** See §9 (common failures) and §16 (hosted-specific table).

## 13. Neon migrations (safe and obvious)

| Action | Command | Notes |
| --- | --- | --- |
| Show status | `pnpm db:migrate:status` | Lists applied/pending; safe read-only |
| Apply pending | `pnpm db:migrate:deploy` | Additive only; never resets/drops |
| Seed reference data | `pnpm db:seed` | Idempotent |
| Create (dev only) | `pnpm db:migrate` | **Never** against Neon |

- `db:migrate:deploy` runs `prisma migrate deploy`: it applies migration files, is
  idempotent, and never generates a new migration, resets the schema, or drops
  data. It fails clearly when `DATABASE_URL` is missing.
- **Preflight:** confirm the target before applying. `pnpm db:migrate:status`
  prints the connected database name and migration count (Prisma masks the
  password). Double-check you are pointed at the Neon database, not a local one.
- Use the **pooled** Neon connection string for `DATABASE_URL` in Render. Never
  put it in a Vercel frontend variable.
- All migrations are additive and compatible with existing construction, mining,
  organisation, finance and presentation data. Never edit an already-applied
  migration; add a new one.

## 14. Worker deployment modes

The worker is a **DB-backed durable queue** (`background_job`) drained by
`apps/api/src/lib/jobs/worker.ts`. It can run **in-process** (`JOBS_WORKER_ENABLED=true`
on the API) or as a **dedicated process** (`pnpm --filter @abuja/api start:worker`).

**Presentation mode** — the worker is optional. To keep the demo simple, set
`JOBS_WORKER_ENABLED=true` on the API (in-process) or `false` and accept that
these asynchronous features do not run: document-expiry sweeps, notification
retries, payment-webhook reconciliation, ledger reconciliation, recurring
alerts, and the pilot digest. No live payment/payout/notification side effects
occur because the synthetic adapters are used regardless.

**Hosted production-style mode** — deploy the worker as a **separate service**:

- Start command: `pnpm --filter @abuja/api start:worker` (no watcher).
- Keep `JOBS_WORKER_ENABLED=false` on the API so only one process drains the
  queue.
- It reads the same `DATABASE_URL` and provider secrets; share only what it needs
  (it does not need `CORS_ORIGINS` or the web origin).
- Job processing is idempotent, retries transient failures, and records permanent
  failures as `DEAD_LETTER` (visible on `/health/ready` and the ops board).
- **Render's free instance type does not provide a continuously-running worker.**
  Use a paid plan for a real worker service; the API-embedded mode is available
  on the web service as an interim if you accept the trade-off.

> A move to SQS/Lambda/ECS for the worker would be a larger refactor and is **out
> of scope** here; it is a separate deployment task. The current worker stays
> safe either way.

## 15. Vercel frontend integration

The web app reads exactly one public variable, resolved at **build time** (Next.js
inlines `NEXT_PUBLIC_*`):

```
NEXT_PUBLIC_API_URL=https://<api-service>.onrender.com
```

- Set it in Vercel → Project → Settings → Environment Variables for the
  Production (and Preview, if desired) environment. Redeploy after changing it.
- Root directory: `apps/web`.
- **Never** add `DATABASE_URL`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`,
  `JWT_SECRET`, `PAYSTACK_SECRET_KEY`, `PAYOUT_SECRET_KEY` or `WEBHOOK_SECRET` to
  Vercel — those are server-only and belong in Render.
- When `NEXT_PUBLIC_API_URL` is unset the client falls back to
  `http://localhost:4000`; in a hosted build always set it.
- When the API is unreachable the app shows an explicit error rather than stale
  or fake data. Presentation mode keeps its synthetic data and side-effect guards.

## 16. Exact hosted-specific troubleshooting

| Symptom | Cause | Action |
| --- | --- | --- |
| Boot: "SYNC_... refused" / "must not be 'mock' in production" | production mode without live providers | set `PAYMENTS_PROVIDER` + keys and `NOTIFICATIONS_PROVIDER` + keys, or switch to the presentation profile (§10) |
| Boot: "S3_BUCKET is required when OBJECT_STORAGE_DRIVER=s3" | driver is `s3` but no bucket | set `S3_BUCKET` in Render |
| Boot: "S3_REGION=auto with no S3_ENDPOINT" (warning) | AWS S3 left at the R2 sentinel | set `S3_REGION` to the real bucket region (e.g. `eu-west-1`) |
| Boot: "CORS_ORIGINS must contain exact origins" | origin has a path / no scheme | use the bare origin `https://<project>.vercel.app` |
| Boot: "CORS_ORIGINS must not contain localhost in production" | dev origin left in prod | replace with the Vercel origin |
| Browser: CORS error on API calls | `CORS_ORIGINS` ≠ the Vercel origin | set it to the exact deployed origin and redeploy |
| `/health/ready` → `storage: down` | bucket/region/keys wrong | run `pnpm storage:check`; verify bucket, region, IAM policy |
| Web shows "API unavailable" | `NEXT_PUBLIC_API_URL` unset/wrong | set it and redeploy Vercel |
| Migrations pending | never applied | `pnpm db:migrate:deploy` |
| Worker nothing happens | no worker running | enable in-process worker or deploy the worker service (§14) |
