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
