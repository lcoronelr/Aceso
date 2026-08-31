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

### Current CI implementation status (as of Phase 7)

`.github/workflows/ci.yml` runs three jobs on every PR and on `main`:

- **quality** — install (frozen lockfile), format check, lint, typecheck,
  `prisma validate`, two real migration runs (dev + test databases against
  ephemeral GitHub Actions Postgres/Redis services), unit tests,
  integration tests, and build (web + API).
- **security** — `pnpm audit --audit-level=high` and a `gitleaks` secret
  scan.
- **docker-build** — builds both `infrastructure/docker/api.Dockerfile`
  and `web.Dockerfile` via Buildx as a validation step (`push: false`) —
  proves the images build, does not publish them anywhere.

What is genuinely still not implemented, of Section "CI/CD pipeline
(target)" above from "Push to container registry" onward: a container
registry push step, migration/health/smoke checks run automatically
against staging, and the production manual-approval gate and production
environment itself — none of that exists.

Staging itself, however, is live: Railway is the selected provider (see
"Staging deployment preparation" below and
[staging-setup.md](./staging-setup.md) for the concrete setup), and it
auto-deploys straight from a `git push` to `main` using its own
git-integrated build, entirely bypassing the registry-push pipeline
described above — `ci.yml`'s `docker-build` job and Railway's deploy are
two separate, uncoordinated build paths today, not one pipeline handing
off to the other. There is no automated migration/health/smoke check
gating a Railway deploy; `pnpm db:migrate` against the staging database
is still a manual step (see staging-setup.md step 5). Playwright end-to-end tests exist
(`tests/e2e/`) and are stable in repeated local runs but are **not** wired
into `ci.yml` — see `tests/e2e/playwright.config.ts`'s own doc comment for
why (multi-service CI orchestration — Postgres, Redis, migrate, seed,
start both apps, wait for readiness — needs its own hardening pass before
it belongs in a required gate).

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
pattern above is mandatory for breaking schema changes.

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
