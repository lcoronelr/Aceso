# Architecture

Acceso is a multi-tenant SaaS platform for condominium and gated-community
visitor access management. This document is the Phase 0 architecture
proposal and is kept up to date as implementation proceeds.

## Current status

**Phases 0–3 are complete.** Foundation (monorepo/tooling/CI), then
authentication, `OrganizationMembership`-based authorization, and tenant
isolation (Phase 2), then the residential structure — units, gates,
resident/guard-to-unit/gate relationships, admin-controlled user
provisioning with one-time account activation, resident/guard
self-service (`/me/units`, `/me/gates`), and the first real admin UI in
`apps/web` — all covered by automated tests running against a real
Postgres/Redis, not mocks (Phase 3). Visitor invitations, QR access
passes, and gate scanning begin in Phase 4 and are intentionally not
implemented yet. See [Development phases](#development-phases) below.

## Guiding constraints

- **Modular monolith, not microservices.** One deployable API organized by
  business domain modules, so domains can be extracted later if needed.
- **Server-authoritative security.** The frontend never determines
  authorization; `organizationId` supplied by a client is never trusted as
  proof of tenant membership.
- **Country-neutral core, Nicaragua-flavored defaults.** Locale, timezone,
  and document-type configuration are data, not hard-coded branches.
- **Data minimization by default.** Each organization's policy controls
  which visitor fields are required.

## System context

```mermaid
flowchart LR
    Resident[Resident PWA]
    Visitor[Visitor Web Portal]
    Guard[Security Scanner PWA]
    Admin[Admin Dashboard]

    Resident --> API
    Visitor --> API
    Guard --> API
    Admin --> API

    API[Backend API - NestJS modular monolith]

    API --> Postgres[(PostgreSQL)]
    API --> Redis[(Redis)]
    API --> Queue[Background Jobs - BullMQ]
    API --> Storage[Private S3-compatible Object Storage]

    Queue --> Notify[Notification Providers]

    CI[GitHub Actions / Jenkins]
    CI --> Registry[Container Registry]
    Registry --> Staging
    Registry --> Production
```

## Component architecture

```mermaid
flowchart TB
    subgraph apps[apps/]
        web[web - Next.js PWA<br/>Resident / Visitor / Guard / Admin UIs]
        api[api - NestJS<br/>domain modules, guards, interceptors]
    end

    subgraph packages[packages/]
        ui[ui - shared React components]
        database[database - Prisma schema + client]
        config[config - env validation, shared config]
        types[types - shared TypeScript types/DTOs]
        validation[validation - zod schemas]
        security[security - token/crypto/password utils]
        eslintcfg[eslint-config]
        tscfg[typescript-config]
    end

    web --> ui
    web --> types
    web --> config
    api --> database
    api --> types
    api --> validation
    api --> security
    api --> config
    web -. REST /api/v1 .-> api
```

## Technology stack

| Layer            | Choice                                                | Rationale                                                                                                                 |
| ---------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Frontend         | Next.js (App Router), React, TypeScript, Tailwind CSS | SSR/CSR flexibility for four distinct UIs, mobile-first, PWA-capable                                                      |
| Backend          | NestJS, TypeScript                                    | Modular monolith with first-class DI, guards, and interceptors — good fit for centralized authorization policy in Phase 2 |
| Database         | PostgreSQL + Prisma                                   | Relational integrity for tenant isolation, migrations, and audit data                                                     |
| Cache/rate-limit | Redis                                                 | Rate limiting, OTP throttling, short-lived caches — never system of record                                                |
| Queue            | BullMQ (Redis-backed)                                 | Notifications, cleanup jobs, retries                                                                                      |
| Object storage   | S3-compatible (MinIO locally)                         | Identity-document uploads via private buckets + signed URLs                                                               |
| Monorepo tooling | pnpm workspaces + Turborepo                           | Single lockfile, cached/parallelized lint/typecheck/test/build across packages                                            |
| Containerization | Docker, Docker Compose                                | Portable across providers; local dev parity                                                                               |
| CI/CD            | GitHub Actions (default) + Jenkinsfile (alternative)  | Spec requires both; only one deploys at a time                                                                            |

## Repository layout

```text
apps/
  web/                  Next.js PWA (Resident, Visitor, Guard, Admin UIs)
  api/                  NestJS modular monolith API

packages/
  ui/                   Shared, accessible React component library
  database/             Prisma schema, migrations, seed scripts, typed client
  config/               Centralized environment validation (zod)
  types/                Shared TypeScript types and DTO contracts
  validation/           Shared zod validation schemas
  security/             Token generation, hashing, crypto helpers
  eslint-config/         Shared ESLint flat config
  typescript-config/    Shared tsconfig bases

infrastructure/
  docker/               Production Dockerfiles for web and api

docs/
  product.md
  architecture.md
  database.md
  security.md
  threat-model.md
  deployment.md
  api.md

tests/
  e2e/                  Playwright end-to-end tests (added from Phase 4 onward)

.github/workflows/      CI (ci.yml)
Jenkinsfile              Alternative CI/CD reference implementation
docker-compose.yml       Local Postgres + Redis + MinIO
PROMPT.md                 Full unabridged engineering specification
```

This matches the structure suggested in the spec, with two intentional
simplifications for Phase 1: `infrastructure/deployment` and `.github`
top-level casing are deferred until Phase 9/10 actually need
provider-specific deployment manifests, and `tests/e2e` is created empty now
and populated starting Phase 4, since there is no user-facing flow to test
end-to-end until then.

## Entry-transaction concurrency (Phase 6 preview)

The single most safety-critical sequence in the system is confirming entry
against a single-use pass. It is documented here because it drives the
`AccessPass`/`AccessEvent` schema decided in Phase 0.

```mermaid
sequenceDiagram
    participant G as Guard Client
    participant A as API
    participant DB as PostgreSQL

    G->>A: POST /access-passes/:token/confirm-entry
    A->>DB: BEGIN
    A->>DB: SELECT ... FOR UPDATE (lock pass row)
    DB-->>A: current status, useCount, maxUses
    A->>A: revalidate tenant, time window, revocation, blocklist
    alt still valid
        A->>DB: UPDATE useCount, status if exhausted
        A->>DB: INSERT AccessEvent(ENTRY)
        A->>DB: INSERT AuditEvent
        A->>DB: COMMIT
        A-->>G: 200 AUTHORIZED
        A--)Queue: enqueue resident notification
    else no longer valid (race lost, expired, revoked)
        A->>DB: INSERT AccessEvent(DENIED)
        A->>DB: INSERT AuditEvent
        A->>DB: COMMIT
        A-->>G: 409 DENIED
    end
```

Two guards scanning the same single-use pass concurrently must serialize on
the row lock so exactly one request observes "still valid." This is
implemented and load-tested starting in Phase 6, not Phase 1.

## Development phases

| Phase | Scope                                                                                                                                       |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 0     | Planning: product/architecture/database/security/threat-model docs — done                                                                   |
| 1     | Foundation: monorepo, tooling, Postgres/Redis via Docker Compose, Prisma configured, Next.js + NestJS skeletons, health endpoint, CI — done |
| 2     | Authentication, `OrganizationMembership`, RBAC, tenant isolation, sessions/refresh-token rotation — done                                    |
| **3** | **Units, residents, guards, gates, guard/resident assignments, admin-controlled provisioning + activation, admin UI — current phase, done** |
| 4     | Resident invitations                                                                                                                        |
| 5     | Visitor registration and access-pass/QR generation                                                                                          |
| 6     | Security scanner, QR validation, entry confirmation, concurrency tests                                                                      |
| 7     | Access history, audit events, in-app notifications                                                                                          |
| 8     | Recurring visitors                                                                                                                          |
| 9     | Security hardening                                                                                                                          |
| 10    | Staging pilot, real-device testing                                                                                                          |

Work stops at the end of Phase 3 until explicitly told to continue.

## Related documents

- [product.md](./product.md) — users, workflows, MVP scope
- [database.md](./database.md) — data model and ER diagram
- [security.md](./security.md) — authN/authZ, tenant isolation, QR security
- [threat-model.md](./threat-model.md) — threats, impact, mitigation
- [deployment.md](./deployment.md) — environments, CI/CD, rollback
- [api.md](./api.md) — API conventions
