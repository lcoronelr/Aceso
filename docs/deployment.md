# Deployment

## Environments

| Environment | Purpose                   | Notes                                                                     |
| ----------- | ------------------------- | ------------------------------------------------------------------------- |
| LOCAL       | Developer machines        | `docker compose up -d` for Postgres/Redis/MinIO                           |
| TEST        | CI runs                   | Ephemeral, ephemeral database, never reused across runs                   |
| STAGING     | Pre-production validation | Auto-deployed after main CI passes                                        |
| PRODUCTION  | Real traffic              | Deploys only the exact image validated in staging, behind manual approval |

Each environment has its own database, Redis instance, object storage
bucket, and secrets. Production data is never used to seed or debug lower
environments; test/staging data is fabricated (see seed scripts).

## Local development

```bash
git clone <repository-url>
cd NCGate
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

### Phase 1 implementation status

`ci.yml` currently runs: install (frozen lockfile), lint, typecheck, unit
tests, Prisma schema validation, and build, against a real ephemeral
Postgres/Redis via GitHub Actions services. Integration/E2E test stages,
Docker image publishing, staging auto-deploy, and production approval gates
are stubbed with clear TODOs and are implemented as the corresponding
product phases land (Docker publish once there is a real API/web surface
worth shipping in Phase 2+, staging deploy once there is infrastructure to
deploy to). Running CI green today proves the toolchain, not a finished
release pipeline.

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

`GET /health` reports process liveness. `GET /health/ready` (added as soon
as the API has real dependencies to check) additionally verifies database
and Redis connectivity, and returns a non-200 status if either is
unreachable, so orchestrators can distinguish "process is up" from "process
can actually serve traffic."
