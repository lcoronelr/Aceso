# syntax=docker/dockerfile:1
#
# Multi-stage build for @acceso/api, using `turbo prune` so the final
# image only contains the api's actual dependency subgraph, not every
# workspace package. Build from the monorepo root:
#   docker build -f infrastructure/docker/api.Dockerfile -t acceso-api .

FROM node:22-alpine AS base
RUN corepack enable

# ---- Prune the workspace down to what @acceso/api actually needs ----
FROM base AS pruner
WORKDIR /app
RUN apk add --no-cache libc6-compat
COPY . .
RUN npx turbo prune @acceso/api --docker

# ---- Install dependencies for the pruned subset ----
FROM base AS installer
WORKDIR /app
RUN apk add --no-cache libc6-compat
COPY --from=pruner /app/out/json/ .
RUN pnpm install --frozen-lockfile
COPY --from=pruner /app/out/full/ .
RUN pnpm --filter @acceso/database db:generate
RUN pnpm turbo run build --filter=@acceso/api

# ---- Minimal, non-root runtime image ----
FROM node:22-alpine AS runner
RUN corepack enable
WORKDIR /app
RUN addgroup --system --gid 1001 acceso && adduser --system --uid 1001 acceso

ENV NODE_ENV=production

COPY --from=installer --chown=acceso:acceso /app .

USER acceso

EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://localhost:4000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "apps/api/dist/main.js"]
