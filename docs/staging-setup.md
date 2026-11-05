# Staging Setup: Exact External Steps

`docs/deployment.md`'s "Staging deployment preparation" section describes what any provider must
supply, deliberately staying provider-agnostic per the architecture's portability constraint. This
document is the opposite: one concrete, recommended path with exact steps, for someone who just
wants a real HTTPS staging URL running with the least effort. **Nothing in this repository can
provision cloud infrastructure by itself** — no `docker`/`gh` CLI, no cloud account, no payment
method exists in the environment these changes were made in. Everything below is repo-side
preparation (already done, verified) plus a numbered list of actions only you can perform, since
they require an account, a payment method, or a browser session this environment doesn't have.

## Why Railway (a recommendation, not a requirement)

Any provider satisfying `docs/deployment.md`'s requirements works — the app has no
provider-specific code. Railway is recommended specifically for a **first pilot staging
deployment** because it minimizes the number of external accounts/steps: one project holds the web
service, the API service, managed Postgres, and managed Redis together; it builds directly from a
Dockerfile in this repo (no separate registry push step to wire up); and it issues a free
`*.up.railway.app` HTTPS domain automatically — no domain purchase or manual TLS cert step needed
to satisfy the HTTPS requirement. Render, Fly.io, and any Kubernetes-based platform work equally
well technically; they just involve more manual steps (registry setup, ingress/cert config) to
reach the same end state for a first pilot deploy.

## What's already prepared in the repository (no action needed)

- `infrastructure/docker/api.Dockerfile` and `web.Dockerfile` — multi-stage, non-root, compiled
  standalone output. Verified building successfully in CI's `docker-build` job on every push.
- `packages/config/src/env.ts`'s `checkProductionSafety` — refuses to boot with placeholder
  secrets or non-HTTPS URLs when `NODE_ENV=production`/`staging`, so a misconfigured deploy fails
  loudly at startup instead of silently running insecurely.
- `GET /health` (liveness) and `GET /health/ready` (DB + Redis connectivity) for the platform's
  health-check configuration.
- Structured JSON logs to stdout — no logging integration needed, any platform that captures
  container output already gets a searchable trail.

## Exact steps

### 1. Create the Railway project and link this repository

1. Go to railway.app, sign in (GitHub sign-in is simplest, since the next step needs repo access
   anyway), and create a **New Project**.
2. Choose **Deploy from GitHub repo**, authorize Railway's GitHub App if prompted, and select this
   repository.
3. Railway will try to auto-detect a service from the repo root — **delete that auto-created
   service** once the project exists; the steps below add the four services explicitly instead,
   since this is a monorepo with two separate Dockerfiles rather than one buildable root.

### 2. Add managed Postgres and Redis

1. In the project, **+ New** → **Database** → **Add PostgreSQL**. Railway provisions it and
   exposes a `DATABASE_URL` variable on that service automatically.
2. **+ New** → **Database** → **Add Redis**. Same thing, exposes `REDIS_URL`.
3. Note both services' names (defaults are usually `Postgres` and `Redis`) — needed for variable
   references in step 4.

### 3. Add the API service

1. **+ New** → **GitHub Repo** → select this repo again (Railway allows multiple services from one
   repo).
2. In that service's **Settings → Build**, set:
   - **Dockerfile Path**: `infrastructure/docker/api.Dockerfile`
   - **Root Directory**: leave as the repo root (the Dockerfile's `COPY . .` step expects the full
     monorepo context, not a subdirectory).
3. In **Settings → Networking**, click **Generate Domain** to get a public
   `<something>.up.railway.app` HTTPS URL. Note it — this is your API's public origin.
4. In **Variables**, add (Railway's `${{ServiceName.VARIABLE}}` syntax references another
   service's variables directly, so Postgres/Redis credentials never need copy-pasting):
   ```
   NODE_ENV=production
   LOG_LEVEL=info
   DATABASE_URL=${{Postgres.DATABASE_URL}}
   REDIS_URL=${{Redis.REDIS_URL}}
   API_PORT=4000
   APP_URL=https://<the web service's domain from step 4.3 below>
   API_URL=https://<this service's own domain from step 3.3 above>
   SESSION_SECRET=<output of: openssl rand -base64 32>
   IDENTITY_HASH_SECRET=<output of: openssl rand -base64 32>
   CLIENT_IP_HEADER=x-real-ip
   ```
   `CLIENT_IP_HEADER` makes rate limits and audit IPs use each visitor's real address instead
   of Railway's proxy (see docs/deployment.md "Client IP behind a proxy", including how to
   verify it). **Existing deployments: add this variable to the API service and redeploy.**
   `OBJECT_STORAGE_*` and `EMAIL_PROVIDER`/`EMAIL_FROM` are optional (see `.env.example`) — leave
   unset; the document-photo-upload and real-email-sending features aren't built yet, so nothing
   depends on them.
5. Deploy. Watch the build logs; once running, curl `https://<api-domain>/health` — expect
   `{"status":"ok"}`-shaped output. If the deploy fails at boot with a `checkProductionSafety`
   error, it means one of the URL/secret values above wasn't set correctly — the error message
   names exactly which variable and why.

### 4. Add the web service

1. **+ New** → **GitHub Repo** → this repo again.
2. **Settings → Build**: **Dockerfile Path**: `infrastructure/docker/web.Dockerfile`, root
   directory left as repo root.
3. **Settings → Networking** → **Generate Domain**. Railway will prompt for a target port — check
   the service's **Deploy Logs** for the actual port Next.js reports listening on (e.g.
   `- Local: http://...:8080`) and use that, **not** a guess. Railway injects its own `PORT`
   environment variable into the container, which the standalone server correctly reads and
   binds to — that's very likely _not_ 3000 (the Dockerfile's `EXPOSE`), and routing the domain
   at the wrong port silently produces a 502 on every request. If it's already wrong, edit the
   domain's target port under Networking rather than regenerating it.
4. **Variables** — use the same-origin proxy setup below (`API_INTERNAL_URL`), **not** a direct
   `NEXT_PUBLIC_API_URL=https://<api-domain>` pointing at the API's public domain. That direct
   setup works in Chrome but silently breaks login persistence in Safari — see "Why the browser
   never talks to the API's public domain directly" below before wondering why.

   ```
   NODE_ENV=production
   NEXT_PUBLIC_API_URL=
   API_INTERNAL_URL=http://<api-service-name>.railway.internal:4000
   ```

   Find `<api-service-name>` under the **API service's** own Settings → Networking → Private
   Networking section (a hostname like `accesoapi.railway.internal` is shown there directly —
   don't guess it from the service's display name). Leave `NEXT_PUBLIC_API_URL` present but
   empty — `apps/web/src/lib/api.ts` treats an explicit empty string (not just unset) as "call the
   API via a relative same-origin path," which `next.config.ts`'s `rewrites()` then forwards
   server-side to `API_INTERNAL_URL`.

   Both `NEXT_PUBLIC_API_URL` and `API_INTERNAL_URL` are read **at build time** (the latter because
   `rewrites()` is evaluated once and baked into `.next/routes-manifest.json`, not re-read at
   server startup) — both reach the Docker build only because `web.Dockerfile` declares matching
   `ARG` lines; Railway auto-passes a service Variable through as a build arg when the Dockerfile
   declares one. If you change either variable later, trigger a fresh **build** (not just a
   restart) for the new value to take effect.

5. Go back to the **API service's** `APP_URL` variable (step 3.4) and fill in this web service's
   real public domain now that you have it (the same `https://accesoweb-....up.railway.app` from
   step 3 above — not the private-networking hostname; the browser's `Origin` header still shows
   the public domain even when the request is proxied server-side, since the rewrite forwards the
   original request's headers, `Origin` included, on to the API), then redeploy the API service so
   its CORS/CSRF-trusted-origin config (`ADDITIONAL_CORS_ORIGINS`, `OriginCheckGuard` — see
   `docs/security.md`) matches reality.

### Why the browser never talks to the API's public domain directly

The natural design — web calls the API's own public HTTPS domain directly via
`NEXT_PUBLIC_API_URL=https://<api-domain>` — technically works and is what earlier revisions of
this guide recommended. It breaks real login persistence in **Safari specifically**: Safari blocks
third-party cookies by default, full stop, regardless of the cookie's `SameSite` attribute. The
web app and API sitting on two different Railway-assigned subdomains
(`accesoweb-....up.railway.app` vs `accesoapi-....up.railway.app`) counts as third-party to Safari
— `*.up.railway.app` is registrable-domain-isolated on the public suffix list, deliberately, so one
Railway customer's subdomain can't read another's cookies. Confirmed directly: logging in against
a live deployment using the direct-URL setup showed the login _response_ succeeding while zero
cookies were actually stored by WebKit (Safari's engine) — not even the correct-looking network
traffic saved it. Chrome doesn't have this restriction, which is why this only surfaces on an
actual iPhone, not in most local testing.

The proxy setup above sidesteps the whole problem: the browser only ever talks to
`accesoweb-....up.railway.app`, and the Next.js server forwards `/api/v1/*` calls to the API over
Railway's private network (`*.railway.internal`, never touching the public internet). From a
cookie's perspective, everything is first-party — Safari has nothing to block. See
`docs/security.md` "Cookies" for the full history of this finding.

### 5. Run the database migration once

Railway's **Settings → Deploy → Custom Start Command** (or a one-off shell via the CLI:
`railway run --service <api-service-name> pnpm --filter @acceso/database db:migrate`) needs to run
`prisma migrate deploy` once against the new database before the API can serve real requests.
Prefer doing this as a manual one-off command the first time, not baked into every container
start, so a redeploy never re-runs migrations unexpectedly.

### 6. Decide on seed data

`pnpm db:seed` creates the exact demo accounts/passwords documented in `docs/demo.md`
(`DevPassword123!` for all seeded users). Running it against staging makes those same
credentials reachable at a public URL. For a closed pilot with people you trust, that may be
fine and convenient; for anything more exposed, either skip seeding (staging starts genuinely
empty — a platform super admin still needs to exist to bootstrap anything, since
`PLATFORM_SUPER_ADMIN` has no self-service or invite path by design, see
docs/security.md; every real organization after that can be created through the
platform super admin's own "Agregar organización" flow at `/platform`, no seeding
required) or change the seeded passwords before running it. This decision belongs to
you, not something to default silently.

### 7. Verify

1. Open the web domain from step 4.3 in a real browser.
2. Confirm the CSP header has no `unsafe-eval` (view the response headers, or
   `curl -sI https://<web-domain>/login | grep -i content-security-policy`) — production builds
   already exclude it (verified locally, see
   [security.md "Security headers"](./security.md#security-headers-phase-7)), this just
   confirms the same is true against the real deployed build.
3. Log in, exercise the resident → visitor → guard flow from `docs/demo.md` end to end.
4. On an actual phone, confirm camera scanning works now that this is real HTTPS (something the
   plain-HTTP LAN testing in `docs/local-phone-testing.md` explicitly could not verify).

## What this does not cover

- **Production** deployment specifically — this document is scoped to staging. Promoting the same
  images to production (manual approval gate, the "never rebuild, redeploy the same image" policy
  in `docs/deployment.md` "Rollback") is a separate, later step once staging has been validated.
- **A custom domain.** The `*.up.railway.app` domain is real HTTPS and sufficient for a pilot;
  pointing a purchased domain at it is a DNS CNAME step you can add later without touching the app.
- **Backups.** Railway's managed Postgres has its own backup offering — check its current retention
  terms against `docs/deployment.md`'s "Backup and restore" minimums before treating a pilot as
  safe to run for real, non-throwaway data.
