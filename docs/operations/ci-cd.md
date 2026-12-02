# CI / CD

Workstream G. The pipeline that gates every change and the local command that
reproduces it exactly. The goal is that anything which reaches staging has
already passed type-checking, unit tests, the full end-to-end suite, a production
build and a dependency audit.

## Continuous integration

Defined in [.github/workflows/ci.yml](file:///home/Sarugami/Documents/ProjectX/.github/workflows/ci.yml).
Runs on every push to `main` and on every pull request.

### Job: `verify` — typecheck · test · build

| Step | Command | What it proves |
| --- | --- | --- |
| Install | `pnpm install --frozen-lockfile` | the lockfile is authoritative |
| Env | `cp .env.example .env` | `env.ts` validates at import; the template carries safe local values |
| Generate | `pnpm generate` | the Prisma client matches the schema |
| Validate | `prisma validate` | the schema is well-formed |
| Type-check | `pnpm typecheck` | all four packages compile |
| Unit tests | `pnpm --filter @abuja/api test:unit` | pure logic (pricing, states, RBAC, jobs, storage, availability) |
| E2E tests | `pnpm --filter @abuja/api test:e2e` | the real HTTP stack over a throwaway embedded PostgreSQL — happy path **and** failure paths |
| Build | `pnpm build` | the API bundle and the Next.js production build succeed |

The e2e suite needs **no service container and no Docker**: `embedded-postgres`
boots a disposable cluster, applies the shipped migrations and runs the seed. The
two e2e files run with `--test-concurrency=1` so they never contend for the
embedded-Postgres port.

### Job: `security` — dependency audit

`pnpm audit --audit-level high` fails the build on any **high or critical**
advisory in the dependency tree. Lower-severity findings remain visible in the
logs. If an upstream advisory is a false positive / unfixable, add a documented
exception rather than lowering the level for the whole tree.

## Continuous delivery

Defined in [.github/workflows/cd.yml](file:///home/Sarugami/Documents/ProjectX/.github/workflows/cd.yml).
It runs from a revision that has **already passed CI on `main`** (`workflow_run`
on the `CI` workflow, plus manual `workflow_dispatch`).

| Job | Environment | What it does |
| --- | --- | --- |
| `build-and-push` | — | builds `apps/api` and `apps/web` images (multi-stage, `pnpm deploy --prod`) and pushes them to GHCR tagged with the short commit SHA |
| `deploy-staging` | `staging` | `migrate:deploy` against the staging DB, `docker compose pull && up -d` on the host over SSH, then `pnpm smoke` against the staging URL |
| `deploy-production` | `production` | the **same image tag**, `migrate:deploy` against production, rollout, smoke — and it does not start until a human approves |

The human approval gate is GitHub's **environment protection rule**: the
`production` environment is configured with required reviewers, so
`deploy-production` pauses ("Waiting for approval") until one of them approves.
Nothing (migrations included) reaches production before that. The artefact is
**promoted, not rebuilt** — staging and production run the identical image digest.

One-time setup:

1. Create environments `staging` and `production`; add required reviewers to
   `production`.
2. Environment secrets — `STAGING_DATABASE_URL`, `STAGING_HOST`, `STAGING_USER`,
   `STAGING_SSH_KEY` and the matching `PRODUCTION_*` set.
3. Repository/environment variables — `STAGING_BASE_URL`, `PRODUCTION_BASE_URL`,
   `NEXT_PUBLIC_API_URL` (baked into the web image at build time) and `DEPLOY_DIR`
   (where [docker-compose.yml](file:///home/Sarugami/Documents/ProjectX/docker-compose.yml)
   lives on the host).
4. On the host: a managed PostgreSQL, S3-compatible storage, a `.env` beside the
   compose file, and SSH access for the deploy user.

The compose file runs `api`, `worker` (same image, `node dist/worker.js`) and
`web`. It deliberately does **not** containerise PostgreSQL — the pilot uses a
managed instance so backups and point-in-time recovery are not hosted on the
pilot box.

If the host or registry differs, only the deploy job's `script:` block changes;
the image build, tagging and gate stay the same.

## Reproducing CI locally

```bash
pnpm verify
```

`verify` runs the same sequence the `verify` job runs — `generate → typecheck →
unit + e2e → build` — so a green run locally means a green run in CI.

## Gaps (tracked)

- **Deploy target is a placeholder host.** The CD workflow is complete and gated,
  but `STAGING_HOST`/`PRODUCTION_HOST` and `DEPLOY_DIR` must point at the real
  pilot infrastructure before the first automated rollout.
- **Lint step deferred.** The repo has no ESLint config yet; `tsc` under
  `strict` is the current static guarantee. Adding ESLint/Prettier is a separate,
  repo-wide change rather than a silent CI addition.
- **Coverage threshold not enforced.** Tests report pass/fail only; a coverage
  gate is a later refinement.
