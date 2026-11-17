<div align="center">
  <img src="docs/assets/logo.svg" alt="Acceso logo" width="120" height="120" />

# Acceso

**Digital visitor and physical-access management for condominiums, gated communities and residential developments.**

[![CI](https://github.com/lcoronelr/Aceso/actions/workflows/ci.yml/badge.svg)](https://github.com/lcoronelr/Aceso/actions/workflows/ci.yml)
![Next.js](https://img.shields.io/badge/frontend-Next.js-000000)
![NestJS](https://img.shields.io/badge/backend-NestJS-e0234e)
![PostgreSQL](https://img.shields.io/badge/database-PostgreSQL-4169e1)
![TypeScript](https://img.shields.io/badge/lang-TypeScript-3178c6)
</div>

Acceso allows residents to securely invite visitors, visitors to register without installing an application, and security personnel to validate time-limited QR access passes at community entrances.

## Table of Contents

- [Core Workflow](#core-workflow)
- [Product Interfaces](#product-interfaces) — [Resident](#resident-portal) · [Visitor](#visitor-portal) · [Security](#security-portal) · [Admin](#administration-portal) · [Platform](#platform-portal)
- [Architecture](#architecture) · [Technology Stack](#technology-stack) · [Repository Structure](#repository-structure)
- [Getting Started](#requirements) — [Requirements](#requirements) · [Local Development](#local-development) · [Environment Variables](#environment-variables) · [Docker](#docker)
- [Quality Checks](#quality-checks) · [Testing Philosophy](#testing-philosophy) · [Development Workflow](#development-workflow)
- [Security Model](#security-model) · [QR Security](#qr-security) · [Privacy](#privacy) · [Roles](#roles) · [Auditability](#auditability)
- [Demo Accounts](#demo-accounts) · [API](#api) · [Database](#database)
- [CI/CD](#cicd) · [Environments](#environments) · [Deployment](#deployment)
- [Documentation](#documentation) · [Roadmap](#current-development-roadmap) · [MVP Success Condition](#mvp-success-condition)
- [Legal / Privacy Review](#legal--privacy-review) · [License](#license)

<details>
<summary><strong>Status: Phase 7 — Pilot Readiness + Organization Settings + Notifications + Operational Hardening</strong> (click to expand)</summary>

> The monorepo foundation, email/password authentication, session/
> refresh-token rotation, and `OrganizationMembership`-based role and
> tenant-isolation enforcement (Phase 2) are implemented and tested
> against a real database. As of Phase 3, organization admins can manage
> units, residents, gates, and security guards — including
> admin-controlled user provisioning with one-time account activation —
> through both a REST API and a real admin UI (`apps/web/src/app/admin`).
> As of Phase 4, a resident can create a secure visitor invitation for
> their own unit, get a shareable registration link (copy / Web Share /
> WhatsApp), and view/revoke their own invitations, through both a REST
> API and a real resident UI (`apps/web/src/app/resident`) —
> server-enforced per-organization policy limits how long/far-ahead/
> how-many. As of Phase 5, a visitor who opens that link can complete a
> policy-driven registration form with no account required
> (`apps/web/src/app/i/[token]`); the invitation atomically becomes
> `REGISTERED`, and a secure, opaque-token `AccessPass` — completely
> separate from the invitation token — is issued and shown to the
> visitor as a mobile-friendly QR code (`apps/web/src/app/p/[token]`)
> they can return to. The resident sees the registered state and can
> revoke the resulting pass. As of Phase 6, a guard logs in
> (`apps/web/src/app/security`), is authorized against a server-derived
> `GuardGateAssignment` for a specific gate, scans a visitor's QR with
> the device camera (scanning alone never consumes the pass), sees a
> server-authoritative AUTHORIZED/DENIED result, optionally completes a
> physical identity check, and confirms entry inside an atomic,
> idempotent, race-safe transaction — a single-use pass becomes unusable
> after one entry, a day-pass supports repeated entry within its
> validity window (entry-only by design — see Security Portal below),
> and the resulting activity is visible to the resident
> and to an organization admin (`apps/web/src/app/admin/access`). As of
> Phase 7, an organization admin can configure their own community
> (`apps/web/src/app/admin/settings` — general info, timezone, and every
> invitation/visitor/security policy field, changes forward-only and
> audited), residents receive in-app notifications for visitor
> registration/entry/exit and pass revocation with per-type preferences
> (`apps/web/src/app/resident/notifications`; in-app, plus opt-in
> WhatsApp arrival notices that are implemented but disabled until
> configured — see docs/whatsapp-setup.md), admins have an operational
> dashboard and a security-relevant audit trail
> (`apps/web/src/app/admin/audit`), the "entered today" view (the product
> is entry-only; there is no exit scan or "currently inside" state) is
> correct regardless of how much access history an organization has
> accumulated (no longer a bounded recent-events window), and a
> multi-role/multi-organization user is asked explicitly which to act as
> instead of the system silently guessing. **Offline/degraded scanning,
> gate hardware integration, and automatic gate opening are not
> implemented; real iPhone/Android camera hardware has not been verified
> on physical devices** — see
> [Current Development Roadmap](#current-development-roadmap),
> [docs/architecture.md](docs/architecture.md#development-phases), and
> [docs/pilot-checklist.md](docs/pilot-checklist.md).

</details>

## Core Workflow

Resident → Creates invitation → Sends secure link → Visitor registers → Secure access pass generated → Visitor arrives → Guard scans QR → Server validates → Guard authorizes entry → Access event recorded → Resident notified.

## Product Interfaces

### Resident Portal

Residents can:

- create visitor invitations
- share invitations
- create permitted recurring access
- revoke passes
- see visitor activity
- manage permitted vehicles
- receive arrival notifications

### Visitor Portal

Visitors can:

- open invitation links without an account
- register required identity information
- review access validity
- receive a secure QR pass

No native application installation is required.

### Security Portal

Security personnel can (`apps/web/src/app/security`):

- scan QR passes with the device camera (never consumes the pass), or enter a code manually
- see a server-authoritative authorization status
- verify visitor information, complete a physical identity check
- confirm or explicitly reject entry
- view their own gate's entry log — "Hoy" (today) and full history

Entry-only by design: the product deliberately does not scan visitors on
the way out (real pilot use showed guards never check this). Not yet
implemented: offline/degraded operation (see
[docs/threat-model.md](docs/threat-model.md#10-offline-scanner-abuse)).

### Administration Portal

Administrators can manage, for their own organization only:

- units
- residents
- security personnel
- gates
- visitors
- access history (`/admin/access`: tenant-scoped log with gate/unit/event filters, "Entradas de hoy" panel)
- policies
- devices
- reports
- audit records

(Visitor blocklist _enforcement_ exists server-side — a blocked visitor
is denied at the gate — but there is no admin screen yet to actually
mark a visitor as blocked.)

### Platform Portal

The platform super admin gets a **mostly read-only, cross-organization**
board (`apps/web/src/app/platform`) — every condominium on the platform,
its unit/resident/guard counts, and its access log, in one place. It
does not manage an individual condo's day-to-day settings — that stays
with that condo's own Administration Portal. Every access is audited
(`PLATFORM_ADMIN_SENSITIVE_ACCESS`). The one write action is onboarding:
"Agregar organización" creates a brand-new organization and provisions
its first Organization Admin (`POST /api/v1/platform/organizations`),
reusing the same activation-link mechanism as resident/guard invites —
see [docs/api.md](docs/api.md) and
[docs/security.md](docs/security.md#admin-controlled-provisioning-and-account-activation).

### How the four portals fit together

Three concerns, in order: how an account gets created for each role, the
day-to-day resident→visitor→guard loop, and who ends up seeing the
result. Every screen in the app refreshes on load/navigation plus a
~20s poll (there's no push/real-time infrastructure) — see
[docs/architecture.md](docs/architecture.md#current-status) — so "who
sees it" below happens within that window, not instantly.

```mermaid
flowchart TD
    subgraph Provisioning["1. Account creation"]
        direction TB
        Seed["Platform Super Admin creates the org<br/>(dev demo org: pnpm db:seed)"] --> OrgExists["Organization exists"]
        OrgExists --> OrgAdminActivate["Org's first Admin activates<br/>(one-time link, sets own password)"]
        OrgAdminActivate --> AddUnit["Admin creates a Unit / house"]
        OrgAdminActivate --> AddResident["Admin adds a Resident<br/>(name + email only, no password)"]
        OrgAdminActivate --> AddGuard["Admin adds a Guard<br/>(name + email only, no password)"]
        AddResident --> ResLink["One-time activation link<br/>shown to the admin"]
        AddGuard --> GuardLink["One-time activation link<br/>shown to the admin"]
        ResLink --> ResActivate["Admin shares the link (WhatsApp, etc.)<br/>Resident opens it, sets own password"]
        GuardLink --> GuardActivate["Admin shares the link<br/>Guard opens it, sets own password"]
    end

    subgraph Operation["2. Day-to-day flow"]
        direction TB
        ResActivate --> ResPortal["Resident Portal"]
        ResPortal --> Invite["Resident creates a visitor invitation"]
        Invite --> VisitorLink["Secure invitation link"]
        VisitorLink --> VisitorPortal["Visitor Portal — no account needed"]
        VisitorPortal --> Pass["Visitor registers — QR Access Pass issued"]
        Pass -.->|visitor arrives| GuardActivate
        GuardActivate --> GuardPortal["Security Portal"]
        GuardPortal --> Scan["Guard scans the QR (or enters the code manually)"]
        Scan --> Validate{"Server validates<br/>pass + visitor status"}
        Validate -->|AUTHORIZED| ConfirmEntry["Guard confirms entry"]
        Validate -->|DENIED| Denied["Access denied, reason shown"]
        ConfirmEntry --> AccessEvent["AccessEvent recorded"]
    end

    subgraph Visibility["3. Who sees it"]
        direction TB
        AccessEvent --> ResSees["Resident: notification + dashboard"]
        AccessEvent --> AdminSees["Org Admin: dashboard, access log,<br/>unit's recent-activity panel"]
        AccessEvent --> PlatformSees["Platform Super Admin:<br/>cross-org board (read-only)"]
    end
```

---

## Architecture

Acceso is designed as a multi-tenant SaaS platform.

Each condominium or residential community is represented as an isolated Organization.

Tenant isolation is enforced server-side.

High-level architecture:

```mermaid
flowchart LR

    Resident[Resident PWA]
    Visitor[Visitor Web Portal]
    Guard[Security Scanner PWA]
    Admin[Admin Dashboard]
    Platform[Platform Board]

    Resident --> API
    Visitor --> API
    Guard --> API
    Admin --> API
    Platform --> API

    API[Backend API]

    API --> Postgres[(PostgreSQL)]
    API --> Redis[(Redis)]
    API -.-> Queue["Background Jobs (planned, not yet built)"]
    API -.-> Storage["Object Storage (planned, not yet built)"]

    Queue -.-> Notify[Notification Providers]

    GitHub[GitHub main branch]
    CI[GitHub Actions: lint/test/build + Docker build validation]
    GitHub --> CI
    GitHub -.->|Railway auto-deploy, git-based, no registry| Staging
    Staging -.->|not yet set up| Production
```

Notifications today are dispatched synchronously within the request
(see [docs/architecture.md](docs/architecture.md#technology-stack)), not
via the "Background Jobs" queue shown above — that queue, and object
storage, are both planned but not yet implemented (no code path uses
either). Staging (Railway) deploys directly from a `git push` to `main`
today; there is no container-registry push step and no production
environment yet — see [docs/staging-setup.md](docs/staging-setup.md)
and [docs/deployment.md](docs/deployment.md#current-ci-implementation-status-as-of-phase-7)
for what's actually wired up versus the CI/CD target design.

---

## Technology Stack

Frontend:

- Next.js
- React
- TypeScript
- Tailwind CSS
- Progressive Web Application

Backend:

- Node.js
- TypeScript
- modular API architecture
- REST
- OpenAPI

Data:

- PostgreSQL
- Prisma
- Redis

Infrastructure:

- Docker
- Docker Compose
- GitHub Actions
- optional Jenkins Pipeline

Testing:

- unit tests
- integration tests
- end-to-end tests
- security-oriented authorization tests

---

## Repository Structure

```text
apps/
  web/                  Next.js PWA (Resident, Visitor, Guard, Admin UIs)
  api/                  NestJS modular monolith API

packages/
  ui/                   Shared, accessible React component library
  database/             Prisma schema, migrations, seed scripts
  config/               Centralized environment validation (zod)
  types/                Shared TypeScript types
  validation/           Shared zod validation schemas
  security/             Token generation, hashing, crypto helpers
  eslint-config/        Shared ESLint flat config
  typescript-config/    Shared tsconfig bases

docs/
  product.md
  architecture.md
  database.md
  security.md
  threat-model.md
  deployment.md
  api.md
  MASTER_SPEC.md          Founding engineering spec/prompt (historical — see docs/architecture.md for current status)
  demo.md                 Scripted end-to-end demo walkthrough
  pilot-checklist.md      Pre-pilot operational checklist
  staging-setup.md        Railway staging deployment guide
  device-testing.md       Real-device (camera/PWA) testing notes
  local-phone-testing.md  Testing the app from a phone on the same LAN during local dev
  mobile-strategy.md      PWA vs. native mobile strategy notes

infrastructure/
  docker/                Dockerfiles for web and api
  postgres-init/         First-boot SQL creating the separate test database (docker-compose only)

tests/
  e2e/                   Playwright critical-path suite (Phase 4, extended Phase 5 + 6) — local-only, not yet in CI

.github/
  workflows/              GitHub Actions CI

Jenkinsfile              Alternative CI/CD reference implementation
docker-compose.yml        Local Postgres, Redis, and MinIO
.env.example
README.md
```

See [docs/architecture.md](docs/architecture.md) for the full rationale behind
this structure and how it maps onto the development phases.

---

## Requirements

Install:

- Node.js 20+ (developed against Node 22)
- pnpm, via Corepack (`corepack enable`) — do not install pnpm separately
- Docker and Docker Compose
- Git

No local PostgreSQL or Redis installation is necessary; Docker Compose runs
both, plus a local MinIO instance for object storage.

---

## Local Development

Clone the repository.

```bash
git clone <repository-url>
cd acceso
```

Install dependencies.

```bash
corepack enable
pnpm install
```

Create local environment configuration.

```bash
cp .env.example .env
```

Fill in `SESSION_SECRET` (`openssl rand -base64 32`). `TEST_DATABASE_URL`
already points at a separate database name (`acceso_test`) by default —
see [Dev/test database separation](#devtest-database-separation) below
for why this must stay a different database from `DATABASE_URL`.

Start infrastructure (PostgreSQL, Redis, MinIO).

```bash
docker compose up -d
```

This also creates the `acceso_test` database on first boot (see
`infrastructure/postgres-init/`). Not using Docker Compose? Create it
once yourself: `createdb acceso_test` (or `psql -c "CREATE DATABASE
acceso_test"`).

Generate the Prisma client and run database migrations — against both
databases, since each is independently migrated.

```bash
pnpm db:generate
pnpm db:migrate
pnpm db:migrate:test
```

Seed local development data.

```bash
pnpm db:seed
```

Start development servers (web on :3000, api on :4000).

```bash
pnpm dev
```

Confirm the foundation is working: open http://localhost:3000/status (shows an
API-connected/disconnected status badge; `/` itself redirects to `/login`) and http://localhost:4000/health/ready
(reports database and Redis connectivity as JSON).

---

## Dev/test database separation

`DATABASE_URL` (your normal local dev database, `acceso`) and
`TEST_DATABASE_URL` (a separate database, `acceso_test`) must never be
the same database. `pnpm test:integration` truncates every table before
each test via `resetDatabase()` — pointed at your dev database, it would
silently destroy real local data every time you ran it.
`apps/api/vitest.integration.config.mts` enforces this itself: it
refuses to run at all if `TEST_DATABASE_URL` is unset or identical to
`DATABASE_URL`, rather than silently falling back to `DATABASE_URL`.
CI uses two genuinely separate Postgres service containers for the same
reason, not just two databases on one server. See
[docs/architecture.md](docs/architecture.md) and
`.github/workflows/ci.yml`.

---

## Quality Checks

Formatting:

```bash
pnpm format:check
```

Lint:

```bash
pnpm lint
```

TypeScript:

```bash
pnpm typecheck
```

Tests:

```bash
pnpm test
```

Integration tests (requires a running Postgres + Redis, and
`TEST_DATABASE_URL` set to a database distinct from `DATABASE_URL` — see
[Dev/test database separation](#devtest-database-separation)):

```bash
pnpm test:integration
```

End-to-end tests (Phase 4, extended Phase 5, `tests/e2e/`): a small
critical-path Playwright suite, not yet wired into CI — see
[tests/e2e/README.md](tests/e2e/README.md) for why and how to run it.
Requires the dev servers already running against seeded data
(`pnpm dev` + `pnpm db:seed`):

```bash
pnpm test:e2e
```

Production build:

```bash
pnpm build
```

Commands must be kept synchronized with the actual repository.

---

## Environment Variables

See:

```text
.env.example
```

Possible configuration categories include:

```text
NODE_ENV=
LOG_LEVEL=

DATABASE_URL=
TEST_DATABASE_URL=
REDIS_URL=

API_PORT=
APP_URL=
API_URL=
NEXT_PUBLIC_API_URL=

SESSION_SECRET=
IDENTITY_HASH_SECRET=

OBJECT_STORAGE_ENDPOINT=
OBJECT_STORAGE_BUCKET=
OBJECT_STORAGE_ACCESS_KEY=
OBJECT_STORAGE_SECRET_KEY=

EMAIL_PROVIDER=
EMAIL_FROM=

ADDITIONAL_CORS_ORIGINS=
```

`NODE_ENV`, `DATABASE_URL`, `REDIS_URL`, `SESSION_SECRET` (32+
characters — generate with `openssl rand -base64 32`; it signs
access-token JWTs), and `IDENTITY_HASH_SECRET` (32+ characters, generated
the same way; a **distinct** secret used only to key the HMAC that makes
visitor document lookups possible without storing a raw document
number — see [docs/security.md](docs/security.md#document-data-security))
are required for the API to boot today (validated by
`@acceso/config` via zod — the process fails fast with a readable error if
they're missing or malformed). **As of Phase 7**, when `NODE_ENV` is
`production` or `staging`, the same validation additionally rejects a
placeholder-shaped `SESSION_SECRET`/`IDENTITY_HASH_SECRET` and a
non-`https://` `APP_URL`/`API_URL` — see
[docs/deployment.md](docs/deployment.md#https-requirement).
`ADDITIONAL_CORS_ORIGINS` (optional, comma-separated) allows more than one
web origin to make credentialed requests to the API — unset for the
default single-frontend topology. `EMAIL_PROVIDER`/`EMAIL_FROM` are
consumed starting Phase 7 but remain optional — only a development
provider (logs safely, sends nothing real) exists; see
[docs/product.md](docs/product.md#notifications-phase-7-email-scope-narrowed-post-phase-7). `TEST_DATABASE_URL` is not read by the API
at all — it's only consumed by `vitest.integration.config.mts`, and only
required to run `pnpm test:integration` — see
[Dev/test database separation](#devtest-database-separation). The rest
are declared now so `.env.example` stays authoritative, and become
required as the phase that consumes them lands.

Never commit real credentials. Production credentials must use secure
environment/secret management — see [docs/deployment.md](docs/deployment.md).

---

## Docker

Build the production images locally (from the repository root, using
`turbo prune` under the hood so each image only ships its own workspace
subgraph):

```bash
docker build -f infrastructure/docker/api.Dockerfile -t acceso-api .
docker build -f infrastructure/docker/web.Dockerfile -t acceso-web .
```

For local development, prefer `docker compose up -d` (Postgres, Redis,
MinIO only) plus `pnpm dev` — the app images above are for staging/production
parity testing, not day-to-day development.

---

## Security Model

Acceso controls access to physical residential environments and processes personal information.

Security is therefore considered part of core functionality.

Important controls include:

- server-side authorization
- strict tenant isolation
- secure authentication
- cryptographically random access tokens
- hashed QR/pass tokens where possible
- time-limited passes
- revocation
- replay protection
- rate limiting
- secure cookies/session management
- audit logging
- input validation
- data minimization
- encrypted network communication
- protected storage
- secrets management
- security headers
- dependency scanning
- PII-safe logging

See:

```text
docs/security.md
docs/threat-model.md
```

---

## QR Security

QR codes must not contain plaintext visitor identity information.

A QR represents an authorization credential.

It does not independently prove a visitor's identity.

The normal online process is:

```text
QR token
    ↓
API
    ↓
Token lookup
    ↓
Validate organization
    ↓
Validate time
    ↓
Validate pass status
    ↓
Validate use count
    ↓
Validate revocation
    ↓
Validate blocklist
    ↓
AUTHORIZED / DENIED
```

Single-use redemption must be transactionally protected against concurrent scans.

---

## Privacy

Acceso follows a data-minimization approach.

An organization may configure which information is necessary for visitor admission.

Possible visitor information:

- legal name
- document type
- document number
- phone
- date of birth
- vehicle plate

Not every organization should necessarily collect every field.

Sensitive data retention must be configurable and legally reviewed before production launch.

---

## Roles

Initial roles:

```text
PLATFORM_SUPER_ADMIN
ORGANIZATION_ADMIN
RESIDENT
SECURITY_GUARD
```

Visitors generally do not require permanent user accounts for standard invitations.

There is no public self-registration endpoint. For local development the
seed script creates one demo user per role; in the running application,
organization admins provision residents and guards themselves (name +
email + role) — see [Demo Accounts](#demo-accounts) and
[docs/security.md](docs/security.md#admin-controlled-provisioning-and-account-activation).

---

## Demo Accounts

`pnpm db:seed` creates one demo organization ("Residencial Demo Managua"),
one user per role, three units (Casa 12/34/71), one gate (Entrada
Principal), the demo resident assigned to Casa 34, the demo guard
assigned to Entrada Principal, one demo invitation (Casa 34, day pass,
`PENDING_REGISTRATION`), and one demo **already-registered** invitation
with its own demo `Visitor`/`VisitorIdentity`/`ConsentRecord`/
`AccessPass` — all sharing a **local-development-only** password. Never
used outside a developer's own machine — staging/production have no
seed step. The seed script is idempotent (upsert-based), so re-running
it is safe.

```text
superadmin@acceso.local     (platform super admin)
admin@demo.acceso.local     (organization admin)
resident@demo.acceso.local  (resident of Casa 34)
guard@demo.acceso.local     (security guard at Entrada Principal)

password: DevPassword123!
```

Log in as `admin@demo.acceso.local` at `/login` to reach the admin UI
(`/admin/units`, `/admin/residents`, `/admin/gates`, `/admin/guards`,
`/admin/access`), as `resident@demo.acceso.local` to reach the resident
UI (`/resident`, `/resident/invitations`), as
`guard@demo.acceso.local` to land directly on the security scanner
(`/security`) — already assigned to Entrada Principal — or as
`superadmin@acceso.local` to land on the cross-organization platform
board (`/platform`). The seed script
also creates a demo `ENTRY` `AccessEvent` for the demo guard/gate/pass,
so `/admin/access` has something real to show immediately. It prints
the demo invitation's public resolve URL
(`GET /api/v1/invitations/resolve/:token`), the already-registered demo
invitation's visitor-registration URL (`/i/:token` — resolves as already
`REGISTERED`), and the demo access pass's QR view URL (`/p/:token`) for
manual testing.

---

## API

API prefix:

```text
/api/v1
```

Main resources:

```text
/auth
/organizations
/me
/units
/residents
/visitors        (created only via /invitations/:token/register; admin directory + block/unblock post-Phase-7)
/invitations
/access-passes
/access-events    (as /organizations/:organizationId/access + /access/current)
/gates
/guards
/security
/policies
/audit
/notifications
/platform
/vehicles         (post-Phase-7: admin registry + /me/vehicles resident self-service)
/devices          (target model only — not yet implemented)
```

Implemented today (Phase 2 + Phase 3 + Phase 4 + Phase 5 + Phase 6 + Phase 7):

```text
POST   /api/v1/auth/login
POST   /api/v1/auth/refresh
POST   /api/v1/auth/activate
POST   /api/v1/auth/logout
POST   /api/v1/auth/logout-all
GET    /api/v1/auth/me
GET    /api/v1/organizations/:organizationId/members
GET    /api/v1/organizations/:organizationId/members/:membershipId

GET    /api/v1/organizations/:organizationId/units
POST   /api/v1/organizations/:organizationId/units
GET    /api/v1/organizations/:organizationId/units/:unitId
PATCH  /api/v1/organizations/:organizationId/units/:unitId
POST   /api/v1/organizations/:organizationId/units/:unitId/residents
DELETE /api/v1/organizations/:organizationId/units/:unitId/residents/:membershipId

GET    /api/v1/organizations/:organizationId/residents
POST   /api/v1/organizations/:organizationId/residents
GET    /api/v1/organizations/:organizationId/residents/:membershipId
PATCH  /api/v1/organizations/:organizationId/residents/:membershipId
POST   /api/v1/organizations/:organizationId/residents/:membershipId/resend-activation

GET    /api/v1/organizations/:organizationId/gates
POST   /api/v1/organizations/:organizationId/gates
GET    /api/v1/organizations/:organizationId/gates/:gateId
PATCH  /api/v1/organizations/:organizationId/gates/:gateId
POST   /api/v1/organizations/:organizationId/gates/:gateId/guards
DELETE /api/v1/organizations/:organizationId/gates/:gateId/guards/:membershipId

GET    /api/v1/organizations/:organizationId/guards
POST   /api/v1/organizations/:organizationId/guards
GET    /api/v1/organizations/:organizationId/guards/:membershipId
PATCH  /api/v1/organizations/:organizationId/guards/:membershipId
POST   /api/v1/organizations/:organizationId/guards/:membershipId/resend-activation

GET    /api/v1/me/units
GET    /api/v1/me/gates
GET    /api/v1/me/invitations
POST   /api/v1/me/invitations
GET    /api/v1/me/invitations/:invitationId
POST   /api/v1/me/invitations/:invitationId/revoke

GET    /api/v1/invitations/resolve/:token   (public, no account required)
POST   /api/v1/invitations/:token/register  (public, no account required)

GET    /api/v1/access-passes/resolve/:token (public, no account required)
POST   /api/v1/me/invitations/:invitationId/pass/revoke

POST   /api/v1/security/gates/:gateId/scan     (guard, read-only, never redeems)
POST   /api/v1/security/gates/:gateId/entries  (guard, atomic + idempotent)
GET    /api/v1/security/gates/:gateId/events   (guard, own gate's entry log — entry-only, no /exits)

GET    /api/v1/organizations/:organizationId/access          (org admin)
GET    /api/v1/organizations/:organizationId/access/current  (org admin — means "entered today," not literally "currently inside")

GET    /api/v1/organizations/:organizationId/dashboard  (org admin)
GET    /api/v1/organizations/:organizationId/settings   (org admin)
PATCH  /api/v1/organizations/:organizationId/settings   (org admin)
GET    /api/v1/organizations/:organizationId/policy     (org admin)
PATCH  /api/v1/organizations/:organizationId/policy     (org admin)
GET    /api/v1/organizations/:organizationId/audit      (org admin)

GET    /api/v1/organizations/:organizationId/visitors               (org admin)
GET    /api/v1/organizations/:organizationId/visitors/:visitorId    (org admin)
PATCH  /api/v1/organizations/:organizationId/visitors/:visitorId    (org admin — block/unblock)

GET    /api/v1/organizations/:organizationId/vehicles               (org admin)
POST   /api/v1/organizations/:organizationId/vehicles               (org admin)
GET    /api/v1/organizations/:organizationId/vehicles/:vehicleId    (org admin)
GET    /api/v1/me/vehicles   (any role — my own registered vehicles)
POST   /api/v1/me/vehicles   (any role — register a vehicle for a unit I live in)

GET    /api/v1/platform/organizations                              (platform super admin)
POST   /api/v1/platform/organizations                              (platform super admin — creates an org + its first admin)
GET    /api/v1/platform/organizations/:organizationId/dashboard    (platform super admin)
GET    /api/v1/platform/organizations/:organizationId/units        (platform super admin)
GET    /api/v1/platform/organizations/:organizationId/access       (platform super admin)
GET    /api/v1/platform/organizations/:organizationId/access/current (platform super admin)

GET    /api/v1/me/notifications              (any role)
GET    /api/v1/me/notifications/unread-count (any role)
POST   /api/v1/me/notifications/:id/read     (any role)
POST   /api/v1/me/notifications/read-all     (any role)
GET    /api/v1/me/notifications/preferences  (any role)
PATCH  /api/v1/me/notifications/preferences  (any role)

GET    /api/v1/me/notifications
GET    /api/v1/me/notifications/unread-count
POST   /api/v1/me/notifications/:id/read
POST   /api/v1/me/notifications/read-all
GET    /api/v1/me/notifications/preferences
PATCH  /api/v1/me/notifications/preferences

GET    /health
GET    /health/ready
```

See [docs/api.md](docs/api.md) for auth details, error codes, and
conventions. OpenAPI documentation is not implemented yet.

---

## Database

PostgreSQL is the source of truth.

Database schema is managed through Prisma migrations.

Production databases must never use destructive schema synchronization commands as a substitute for reviewed migrations.

See:

```text
docs/database.md
```

---

## CI/CD

Default CI/CD platform:

GitHub Actions.

Pull-request gates include:

```text
Formatting
Lint
Typecheck
Unit tests
Integration tests
Build
Migration validation
Security checks
Docker build
```

Merge to main triggers staging deployment after successful CI.

Production deployment uses a protected production environment and approval process.

The production artifact should be the same immutable container image validated in staging.

An equivalent `Jenkinsfile` is maintained for environments using Jenkins.

---

## Environments

```text
LOCAL
TEST
STAGING
PRODUCTION
```

Each environment must use isolated:

- databases
- caches
- storage configuration
- credentials

---

## Deployment

Applications are containerized using Docker.

General deployment process:

```text
Commit
  ↓
Pull Request
  ↓
CI Quality Gates
  ↓
Merge
  ↓
Build Docker Image
  ↓
Push Immutable Image
  ↓
Deploy Staging
  ↓
Smoke / E2E Test
  ↓
Production Approval
  ↓
Deploy Same Image
  ↓
Health Check
```

See:

```text
docs/deployment.md
```

---

## Auditability

Security-sensitive actions create audit events.

Implemented today (Phase 2 + Phase 3 + Phase 4 + Phase 5 + Phase 6 + Phase 7):
login/logout, refresh-token reuse detection, authorization denials,
unit/gate creation and updates, resident and guard membership
creation/updates, resident-to-unit and guard-to-gate assignment/removal,
account activation issuance and completion, invitation creation and
revocation, visitor registration, access-pass creation, access-pass
revocation, consent acceptance, entry confirmation, entry denial, exit
confirmation, organization settings updates, organization policy
updates. Visible to organization admins for their own organization at
`/admin/audit`.
Examples planned for later phases: manual override, device changes,
policy changes. See [docs/security.md](docs/security.md#logging-and-pii)
for the exact, current action list.

Audit records are not editable through normal application workflows.

---

## Testing Philosophy

Critical physical-access logic requires automated testing.

Important test scenarios include:

- valid pass accepted
- expired pass rejected
- revoked pass rejected
- reused single-use pass rejected
- visitor outside allowed time rejected
- blocked visitor rejected
- unauthorized role rejected
- cross-tenant access rejected
- concurrent double redemption allows exactly one successful entry

---

## Development Workflow

Create feature branch.

```bash
git checkout -b feature/example
```

Make changes.

Run:

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Open pull request.

Required CI checks must pass before merge.

---

## Documentation

Technical documentation lives in:

```text
docs/
```

Important documents:

```text
product.md
architecture.md
database.md
security.md
threat-model.md
api.md
deployment.md
staging-setup.md
pilot-checklist.md
demo.md
device-testing.md
local-phone-testing.md
mobile-strategy.md
MASTER_SPEC.md    (historical founding spec, not a living status doc)
```

Update documentation when architecture or important business rules change.

---

## Current Development Roadmap

Phase 0 — Product and architecture (done)

Phase 1 — Repository foundation (done)

Phase 2 — Authentication and multitenancy (done)

Phase 3 — Units, residents, guards, gates, and admin UI (done)

Phase 4 — Resident invitations, invitation policy, public token resolution, resident UI (done)

Phase 5 — Visitor registration and access passes (done)

Phase 6 — QR scanner and gate admission (done)

Phase 7 — Pilot readiness: org settings/policy UI, notifications, admin
audit/dashboard, corrected current-visitors scaling, PWA/scanner/error-
experience hardening, structured logging/security headers/CORS/env
validation (done — real iPhone/Android camera hardware still not
verified on physical devices, see docs/pilot-checklist.md)

Phase 8 — Recurring access

Phase 9 — Security hardening

Phase 10 — Staging pilot

---

## MVP Success Condition

The MVP succeeds when a real resident can invite a real visitor from a phone, that visitor can register without installing an application, receive a secure access pass, arrive at the community, have the pass scanned by a guard, and have the resulting authorized or denied admission securely recorded. This will be tested on the Pilot, whenever that is done.

---

## Legal / Privacy Review

Before production use, obtain appropriate local legal review regarding:

- collection of personal information
- visitor consent
- identity-document processing
- retention periods
- security-camera integrations
- biometric processing if ever introduced
- resident/visitor privacy notices
- data-processing agreements

Technical implementation must not be treated as legal approval.

---

## License

License to be determined.
