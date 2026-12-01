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

CD follows the [deployment runbook](file:///home/Sarugami/Documents/ProjectX/docs/operations/deployment-runbook.md):
build once, deploy to **staging**, run `migrate:deploy`, smoke-test
(`/health`, `/health/ready`, an OTP login round-trip), promote the **same
artefact** to production behind a feature flag where risky, and watch for 30
minutes. Migrations are forward-only; rollback is redeploy + snapshot restore.

## Reproducing CI locally

```bash
pnpm verify
```

`verify` runs the same sequence the `verify` job runs — `generate → typecheck →
unit + e2e → build` — so a green run locally means a green run in CI.

## Gaps (tracked)

- **Staging/production deploy is documented, not automated.** The workflow stops
  at verified build artefacts; wiring `deploy` jobs to the target host and adding
  environment protection rules is the next step (needs the host/registry to be
  chosen).
- **No container image build.** `apps/api` and `apps/web` are built as Node
  artefacts; a `Dockerfile` + image push belongs with the deploy automation.
- **Lint step deferred.** The repo has no ESLint config yet; `tsc` under
  `strict` is the current static guarantee. Adding ESLint/Prettier is a separate,
  repo-wide change rather than a silent CI addition.
- **Coverage threshold not enforced.** Tests report pass/fail only; a coverage
  gate is a later refinement.
