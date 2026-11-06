# Deployment

## Environments

| Environment | Purpose                   | Notes                                                                                                                                                                                                      |
| ----------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| LOCAL       | Developer machines        | `docker compose up -d` for Postgres/Redis/MinIO                                                                                                                                                            |
| TEST        | CI runs                   | Ephemeral, ephemeral database, never reused across runs                                                                                                                                                    |
| STAGING     | Pre-production validation | **Target:** auto-deployed after main CI passes. **Actual today:** Railway auto-deploys from `git push` to `main` directly, independent of (not gated by) CI — see "Current CI implementation status" below |
| PRODUCTION  | Real traffic              | Deploys only the exact image validated in staging, behind manual approval — **not yet set up; no production environment exists today**                                                                     |

Each environment has its own database, Redis instance, object storage
bucket, and secrets. Production data is never used to seed or debug lower
environments; test/staging data is fabricated (see seed scripts).

## Local development

```bash
git clone <repository-url>
cd acceso
cp .env.example .env
pnpm install
docker compose up -d
pnpm db:migrate
pnpm db:seed
pnpm dev
```

`docker compose up -d` starts Postgres, Redis, and MinIO (local
S3-compatible storage) — no local Postgres/Redis install is required.

## CI/CD pipeline (target — see current implementation status below)

```text
Commit
  -> Pull Request
  -> CI quality gates (format, lint, typecheck, unit tests, integration
     tests, build, Prisma validate, dependency/secret scan, Docker build)
  -> Merge to main
  -> Full CI again
  -> Build immutable Docker image, tag with git SHA
  -> Push to container registry
  -> Deploy to STAGING automatically
  -> Migration check, health check, smoke tests, critical E2E tests
  -> Manual production approval
  -> Deploy the SAME image to PRODUCTION (never rebuilt)
  -> Health check, readiness check, smoke test, monitor
```

GitHub Actions (`.github/workflows/ci.yml`) is the default pipeline.
`Jenkinsfile` is an equivalent alternative implementation for teams running
Jenkins; the two are not required to run simultaneously.

### Current CI implementation status

GitHub Actions (`.github/workflows/ci.yml`) is the primary pipeline. It
runs on every PR and on `main`:

- **quality** — install (frozen lockfile), Prisma client generation,
  format check, lint, typecheck, `prisma validate`, migrations against a
  migration-validation database and a separate integration-test database,
  unit tests, integration tests (Redis logical DB 15, never the dev
  keyspace), and production build.
- **security** — `pnpm audit --audit-level=high` and a `gitleaks` scan.
- **e2e** — one job per Playwright project (desktop Chromium, Android-
  shaped Chromium, iPhone-shaped WebKit), each running
  `pnpm verify:e2e --project=<name>` on fresh service containers against
  production builds. See tests/e2e/README.md.
- **docker-build** — builds both Dockerfiles via Buildx (`push: false`),
  validation only.

`Jenkinsfile` is an optional reference with the same verification stages;
its deploy stages are placeholders, because deployment happens on Railway.

**Deployment today is Railway** (see [staging-setup.md](./staging-setup.md)):
it builds `infrastructure/docker/{api,web}.Dockerfile` itself and deploys on
every push to `main`. That build is independent of CI unless the
**Wait for CI** flag is enabled in each Railway service's settings
([Railway docs](https://docs.railway.com/deployments/github-autodeploys)):
deployments then wait for the GitHub Actions run on that commit and are
skipped if it fails. `ci.yml` already meets its requirement (a workflow
that runs on push to `main`). **Recommended for the API and web services**;
it is a dashboard setting, so confirm it there — this repository cannot
see it.

Migrations are applied separately (staging-setup.md step 5). Railway's docs
recommend a **pre-deploy command** rather than relying on CI for steps that
must run before every deploy; for this repo that would be
`pnpm --filter @acceso/database db:migrate` on the API service. Only
adopt it while every migration stays backward compatible with the
previous release (see "Migrations" and "Rollback").

### Builds and NODE_ENV

`apps/web`'s `build` script pins `NODE_ENV=production`. Without that, a
build run from a shell that exported the development `.env`
(`NODE_ENV=development`) silently produced a production bundle whose CSP
allowed `'unsafe-eval'` (verified: `script-src` in
`.next/routes-manifest.json`). Runtime `NODE_ENV` is set by the Dockerfiles
(`production`); the API accepts `development | test | staging |
production` and applies the https/secret/email checks to the last two.
`scripts/verify-e2e.sh` runs the API with `NODE_ENV=test` because those
checks require https, which a local browser run cannot provide.

### Client IP behind a proxy

Rate limits and audit IPs use `request.ip`. Behind a hosting proxy that
is the proxy's address unless configured, which would put every user in
one bucket per limit. Two settings (API service only; validated at boot):

- **`CLIENT_IP_HEADER`** — use one header the platform's edge sets on
  every request. **Railway: set `CLIENT_IP_HEADER=x-real-ip`.** Railway's
  public-networking docs list `X-Real-IP` as "the client's remote IP";
  they do not document `X-Forwarded-For` ordering. This is correct for
  both topologies: browser → web (Next.js proxy forwards the original
  headers over private networking) → API, and browser → API's public
  domain. It relies on every public route to the API passing through
  Railway's edge (true unless you add another public entry point); a
  value that is not an IP address is ignored.
- **`TRUST_PROXY`** — Express's standard `X-Forwarded-For` handling, for
  other hosts: a hop count or proxy addresses/CIDRs. `true` is refused at
  boot (it trusts the client-supplied leftmost entry).

Neither set (the default) means the socket address is the client — right
for local development.

**Verify after deploying** (no credentials needed beyond your own login):
sign in once from Wi-Fi and once from a phone on mobile data, then open
`/admin/audit` (or query `audit_events`) and confirm the two
`LOGIN_SUCCESS` rows show your two real public IPs, not one private
`10.x`/`100.64.x` address. If a CDN (e.g. Cloudflare/Fastly) is put in
front of Railway, re-check: Railway staff have reported `X-Real-IP` then
showing the CDN edge.

## Secrets

- Never committed to git. `.env.example` lists required variable names and
  shapes only.
- Local: `.env` file (git-ignored).
- Staging/Production: the hosting provider's secret manager (exact provider
  is intentionally undecided in Phase 1 — see
  [architecture.md](./architecture.md) "deployment portability" note).

## Migrations

- `prisma migrate dev` locally; `prisma migrate deploy` in CI/CD against
  staging and production.
- `prisma db push` is never used outside a developer's own scratch
  database.
- Destructive changes (column drops, renames) use an expand-and-contract
  strategy: add the new shape, migrate data/reads, then remove the old
  shape in a later, separately reviewed migration.
- A database backup is required before any migration classified as
  dangerous (drops, long-lock operations) runs against production.

## Rollback

Rollback redeploys the previous known-good immutable image tag (by git
SHA) — production never rebuilds from source to "roll back." Any migration
shipped alongside a rolled-back release must itself be backward compatible
with the previous code version, which is why the expand-and-contract
pattern above is mandatory for breaking schema changes. The concrete
Railway steps are in [operations.md](./operations.md#rollback), including
the extra procedure for rolling back past the WhatsApp outcome migration
(new enum values older releases cannot read; delivery rows must never be
made retryable).

## Health and readiness

`GET /health` reports process liveness only — it never touches Postgres or
Redis, so an orchestrator can tell "the process is hung" apart from "a
dependency is degraded." `GET /health/ready` checks both database and
Redis connectivity via Terminus health indicators and returns a non-2xx
status if either is unreachable. Neither route depends on the email
notification provider being configured or reachable — a notification
delivery outage must never make the entire access-control API report
unready (see docs/security.md "Notification reliability"); there is
currently nothing in `/health/ready`'s check list that could make that
happen, and it should stay that way.

## Backup and restore

The concrete Railway procedure (scheduled backups, PITR, verified
off-platform dumps with `pnpm verify:restore`) is in
[operations.md](./operations.md#backups-and-restore).

**This application implements no backup logic of its own** — Postgres
backups are an infrastructure/hosting responsibility, not application
code. Minimum requirements for any real deployment:

- **Daily automated Postgres backup** (or more frequent, depending on the
  hosting provider's offering — e.g. managed Postgres services typically
  offer continuous WAL-based point-in-time recovery for free).
- **Retention**: at minimum 7 daily backups and 4 weekly backups for a
  pilot; extend once real usage volume and the organization's own data-
  retention policy (see docs/security.md "Privacy and retention") are
  known.
- **Encrypted storage** for backup artifacts, at rest and in transit to
  wherever they're stored.
- **A documented, actually-tested restore procedure.** A backup that has
  never been restored is not a backup — see docs/pilot-checklist.md
  "Backup / restore," which requires a human to have restored one into a
  scratch database before pilot go-live.
- **A backup taken immediately before any dangerous migration** (see
  "Migrations" above).

Redis in this system is a cache/rate-limit/session-adjacent store, never
the system of record (see docs/architecture.md) — losing it loses active
rate-limit windows and forces re-authentication, not durable data. It does
not need the same backup discipline as Postgres.

## HTTPS requirement

**Production and staging must use HTTPS.** This is not a soft
recommendation — three separate things break without it:

1. **Camera access** (`getUserMedia`, used by the guard QR scanner) is a
   secure-context-only browser API. It works on `http://localhost` for
   local development, but a deployed `http://` origin will simply never
   be granted camera permission.
2. **Secure cookies** — the refresh-token cookie sets `Secure: true`
   whenever `NODE_ENV=production` (see docs/security.md "Cookies"), which
   browsers refuse to send back over a plain HTTP connection.
3. **PWA installability** — "Add to Home Screen" / install-prompt behavior
   on both iOS and Android requires a secure context.

Enforced at the config layer, not left as a deployment-documentation-only
promise: `packages/config/src/env.ts` rejects a non-`https://`
`APP_URL`/`API_URL` at boot whenever `NODE_ENV` is `production` or
`staging` (see its `checkProductionSafety` function) — a misconfigured
insecure deployment fails to start rather than silently running degraded.
Localhost development remains `http://` and unaffected, since
`NODE_ENV=development` skips this check.

## Staging deployment preparation

No specific cloud provider has been selected yet — this section documents
what any target must provide, not a specific one, per
docs/architecture.md's "deployment portability" constraint (no
Vercel/AWS/single-vendor lock-in in application code). For a concrete,
recommended provider with exact numbered steps (account creation,
service configuration, environment variables) rather than requirements
only, see [staging-setup.md](./staging-setup.md).

Required infrastructure for a staging (and later production) deployment:

- **Web service**: runs `infrastructure/docker/web.Dockerfile`'s compiled
  Next.js standalone output (`node apps/web/server.js`). Needs
  `NEXT_PUBLIC_API_URL` set at build time to the deployed API's public
  origin.
- **API service**: runs `infrastructure/docker/api.Dockerfile`'s compiled
  output (`node apps/api/dist/main.js`). Needs the full env var set from
  `.env.example`, with production-appropriate values (real secrets, HTTPS
  URLs — see "HTTPS requirement" above).
- **PostgreSQL**: a managed instance is strongly preferred over
  self-hosting for a pilot (automated backups, point-in-time recovery come
  built in with most providers).
- **Redis**: managed or self-hosted; no data durability requirement (see
  above), so a smaller/cheaper tier is appropriate.
- **HTTPS termination**: either the platform's own load balancer/ingress
  or a reverse proxy in front of both services — both `apps/web` and
  `apps/api` expect to run behind TLS termination, not to terminate TLS
  themselves.
- **DNS/domain**: one domain (or subdomain) each for the web app and the
  API, or a single domain with a path-based split — either is compatible
  with the CORS configuration in `apps/api/src/main.ts`
  (`ADDITIONAL_CORS_ORIGINS` supports more than one allowed web origin if
  needed).
- **Environment secrets**: injected via the platform's secret manager, not
  baked into the Docker image (see "Secrets" above) and not passed as
  plain build args that would end up in image layers.
- **Backups**: see "Backup and restore" above.
- **Logging**: the API already emits structured JSON to stdout (see
  docs/security.md "Structured logging") — any platform that captures
  container stdout (which is effectively all of them) needs no additional
  application-side logging integration to get a searchable trail.
- **Health checks**: point the platform's health-check mechanism at
  `GET /health` for liveness and `GET /health/ready` for readiness/startup
  gating.
