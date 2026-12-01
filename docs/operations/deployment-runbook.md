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

## 3. Database migrations

| Action | Command |
| --- | --- |
| Create (dev) | `pnpm --filter @abuja/db migrate` (`prisma migrate dev`) |
| Apply (staging/prod) | `pnpm --filter @abuja/db migrate:deploy` (`prisma migrate deploy`) |
| Rollback | restore from the pre-deploy snapshot (see `backup-and-restore.md`) — migrations are forward-only |

**Rule:** never run `migrate dev` against staging/production. `migrate dev` may
reset data. Deployments use `migrate:deploy` against a snapshot taken first.

## 4. Release procedure

1. Take a database snapshot (see `backup-and-restore.md`).
2. Deploy to **staging**; run `migrate:deploy`; run smoke checks:
   - `GET /health` → `status: ok`
   - `GET /health/ready` → all components `up` (mock/console shows `degraded` only in non-prod)
   - OTP login round-trip.
3. Run the e2e suite against staging.
4. Promote the same artefact to **production** behind a feature flag where the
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

## 8. Common failures

| Symptom | Likely cause | Action |
| --- | --- | --- |
| Process exits at boot with "Environment configuration refused to start" | placeholder secret / mock provider / localhost CORS in prod | fix the listed item; redeploy |
| `/health/ready` → `database: down` | DB unreachable / bad `DATABASE_URL` | verify connectivity + credentials |
| `/health/ready` → `storage: down` | uploads volume unwritable (`local`) or bucket unreachable/`S3_BUCKET` wrong (`s3`) | fix mount/permissions, or verify bucket/credentials |
| `503` on ready | a dependency down | do not shift traffic until green |
