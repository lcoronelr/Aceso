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
# NEXT_PUBLIC_ vars are baked into the client bundle at build time, not
# read at runtime - a platform Variable alone (Railway, or any other
# Docker-based host) never reaches this RUN step unless the Dockerfile
# declares a matching ARG. Railway (and most build-arg-aware platforms)
# then auto-passes the service Variable of the same name through as a
# build arg. Defaults to localhost:4000 to preserve existing local/CI
# behavior when no build arg is supplied (see .github/workflows/ci.yml's
# docker-build job, which builds without one).
ARG NEXT_PUBLIC_API_URL=http://localhost:4000
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
# Same build-arg threading as NEXT_PUBLIC_API_URL above, for a second
# reason specific to this var: next.config.ts's rewrites() (the
# same-origin API proxy — see its own comment for why it exists) is
# evaluated once at build time and baked into .next/routes-manifest.json,
# not re-read at server startup the way a typical runtime env var would
# be. Deliberately no default value (unlike NEXT_PUBLIC_API_URL above) -
# an empty ARG means rewrites() sees an empty string, which it already
# treats as "no proxy configured," so builds that don't pass this build
# arg (local, CI's docker-build validation) keep today's direct-call
# behavior with zero change.
ARG API_INTERNAL_URL
ENV API_INTERNAL_URL=$API_INTERNAL_URL
# The `echo` isn't debugging output - it's load-bearing. Confirmed live on
# Railway: changing only a build-arg's *value* (not the Dockerfile itself)
# did not bust this layer's cache - the build "completed" in under a
# second and silently shipped the previous ARG values. Docker computes a
# RUN layer's cache key from the instruction's literal, variable-expanded
# text, so referencing both ARGs directly inside the RUN command ties the
# cache key to their actual values, not just to whether the Dockerfile's
# own text changed. Do not remove this echo as unnecessary cleanup.
RUN echo "Building with NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL API_INTERNAL_URL=$API_INTERNAL_URL" \
  && pnpm turbo run build --filter=@acceso/web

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
