# syntax=docker/dockerfile:1
#
# Multi-stage build for @acceso/web, using `turbo prune` and Next.js
# standalone output to keep the final runtime image small. Build from the
# monorepo root:
#   docker build -f infrastructure/docker/web.Dockerfile -t acceso-web .

FROM node:22-alpine AS base
RUN corepack enable

FROM base AS pruner
WORKDIR /app
RUN apk add --no-cache libc6-compat
COPY . .
RUN npx turbo prune @acceso/web --docker

FROM base AS installer
WORKDIR /app
RUN apk add --no-cache libc6-compat
COPY --from=pruner /app/out/json/ .
RUN pnpm install --frozen-lockfile
COPY --from=pruner /app/out/full/ .
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm turbo run build --filter=@acceso/web

FROM node:22-alpine AS runner
WORKDIR /app
RUN addgroup --system --gid 1001 acceso && adduser --system --uid 1001 acceso

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

COPY --from=installer --chown=acceso:acceso /app/apps/web/.next/standalone ./
COPY --from=installer --chown=acceso:acceso /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=installer --chown=acceso:acceso /app/apps/web/public ./apps/web/public

USER acceso

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://localhost:3000/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "apps/web/server.js"]
