# syntax=docker/dockerfile:1

# ---------------------------------------------------------------------------
# Abuja API image (Workstream G / §6)
#
#   docker build -f apps/api/Dockerfile -t abuja-api .
#
# Two stages: a builder that installs, generates the Prisma client, compiles the
# TypeScript and produces a *self-contained* production bundle with
# `pnpm deploy --prod`; and a slim runtime that carries only that bundle. The
# generated Prisma client is CommonJS and is deliberately kept external to the
# ESM bundle, so it is copied into the deployed store entry below.
# ---------------------------------------------------------------------------

FROM node:22-bookworm-slim AS builder
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable
WORKDIR /repo

# Manifests first so the (slow) dependency layer is cached across source edits.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/db/package.json packages/db/
COPY packages/shared/package.json packages/shared/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile

# Then the source.
COPY . .

# `env.ts` validates process.env at import time and the prisma CLI reads a root
# `.env`; the committed template carries safe local values (same as CI).
RUN cp .env.example .env \
 && pnpm generate \
 && pnpm --filter @abuja/api build \
 && pnpm --filter @abuja/api deploy --prod /app

# `pnpm deploy` ships only what the package declares, and the generated Prisma
# client is a build product rather than a shipped file — so it is absent from
# the deployed node_modules. Copy it next to the deployed `@prisma/client` so
# `require('.prisma/client')` resolves at runtime.
RUN cp -r node_modules/.pnpm/@prisma+client@*/node_modules/.prisma \
          /app/node_modules/.pnpm/@prisma+client@*/node_modules/

# ---------------------------------------------------------------------------
FROM node:22-bookworm-slim AS runtime
# Production posture: the app reads NODE_ENV/APP_ENV and refuses to boot with
# mock providers, a placeholder secret, localhost CORS or an insecure public URL.
ENV NODE_ENV=production
ENV API_PORT=4000
WORKDIR /app
COPY --from=builder /app/ ./

# Unprivileged. In production nothing is written to the container disk (object
# storage is S3-compatible); the `local` uploads driver is a dev-only path.
USER node
EXPOSE 4000

# Liveness only — readiness (`/health/ready`) touches PostgreSQL and the
# providers, so the platform's own probe uses the cheap endpoint.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.API_PORT||4000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# `dist/worker.js` is in the same image; run it with
# `command: ["node", "dist/worker.js"]` to scale workers independently.
CMD ["node", "dist/server.js"]
