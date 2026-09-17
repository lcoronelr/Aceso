# Architecture

Acceso is a multi-tenant SaaS platform for condominium and gated-community
visitor access management. This document is the Phase 0 architecture
proposal and is kept up to date as implementation proceeds.

## Current status

**Phases 0–7 are complete.** Foundation (monorepo/tooling/CI), then
authentication, `OrganizationMembership`-based authorization, and tenant
isolation (Phase 2), then the residential structure — units, gates,
resident/guard-to-unit/gate relationships, admin-controlled user
provisioning with one-time account activation, resident/guard
self-service (`/me/units`, `/me/gates`), and the first real admin UI in
`apps/web` (Phase 3). Phase 4 added resident-created visitor invitations:
a secure, opaque registration link a resident can share, a public
token-resolution endpoint, server-enforced per-organization invitation
policy, and the first resident-facing UI (`apps/web/src/app/resident`).
Phase 5 built visitor self-registration on top of that link: a visitor
who opens it completes a policy-driven registration form, the server
re-validates the invitation from scratch, an organization-scoped
`Visitor` (and `VisitorIdentity` when a document is required) is
created or safely reused, consent is recorded, the invitation
atomically transitions to `REGISTERED`, and exactly one `AccessPass` —
with its own, completely separate opaque token — is created and shown
to the visitor as a QR code (`apps/web/src/app/p/[token]`). See
[Visitor registration flow](#visitor-registration-flow-phase-5) below.
Phase 6 closes the loop at the physical gate: a guard logs in
(`apps/web/src/app/security`), is authorized against a server-derived
`GuardGateAssignment` (never a client-supplied gate id), scans a
visitor's QR with the device camera (`qr-scanner`, read-only —
scanning never redeems the pass), sees a server-authoritative
AUTHORIZED/DENIED decision, optionally completes a physical
identity check, and confirms entry inside an atomic, idempotent,
race-safe transaction that increments `AccessPass.useCount`, marks it
`USED` when exhausted, and records an append-only `AccessEvent`. A
tenant-scoped admin access log (`apps/web/src/app/admin/access`) is
also implemented. (This phase originally paired entry confirmation with
exit confirmation; exit scanning was later removed from the product —
see "Entry-only guard portal" below.) See
[Entry/exit transaction & concurrency](#entryexit-transaction--concurrency-phase-6)
below. Offline scanning, gate hardware integration, and automatic gate
opening remain explicitly out of scope — see
[threat-model.md](./threat-model.md#10-offline-scanner-abuse).

Phase 7 turned the technically-functional MVP into something a real
condominium can pilot: a corrected, scale-independent "currently inside"
query (`DISTINCT ON`, not a bounded event window — see
[database.md](./database.md#current-visitors--superseded-by-entered-today-post-phase-7)); a
full organization-settings/policy admin UI (`/admin/settings`) with
forward-only policy semantics; an outbox-pattern notification domain
(`Notification`/`NotificationPreference`, in-app fully implemented, email
architected behind a provider interface with only a development
implementation, WhatsApp architected-only) wired into
registration/entry/exit/revocation without being able to affect their
success/failure; an admin audit view (`/admin/audit`) and operational
dashboard; a guard-facing "currently inside" view; explicit multi-role/
multi-organization login disambiguation (`/select-role`) instead of
silently guessing; structured JSON logging, security headers, explicit
CORS, and production-only environment-safety checks (weak-secret and
non-HTTPS rejection); and a real bug fix in the camera scanner's effect
dependencies. See [security.md](./security.md) for the full detail behind
each of these. All of the above is covered by automated tests running
against a real, dedicated test database (see [database.md](./database.md)
and [security.md](./security.md#time-handling)), not mocks. See
[Development phases](#development-phases) below.

**Entry-only guard portal (post-Phase-7).** Real staging use showed
guards at a residential gate never check visitors on the way out — exit
scanning was removed from `apps/web/src/app/security` entirely (no mode
toggle, camera scan always confirms entry), and
`POST /security/gates/:gateId/exits`/`SecurityService.confirmExit` were
deleted outright rather than left dead. The guard portal instead gained
a "Registro de entradas" (entry log) screen with Hoy/Historial views,
backed by a new guard-scoped `GET /security/gates/:gateId/events` that
reuses `AccessService.list` (the same infra the admin access log already
used) rather than duplicating query logic. With no code path left that
ever creates an `EXIT` `AccessEvent`, "currently inside" (`DISTINCT ON`,
introduced in Phase 7 above) stopped being meaningful — it would grow
unboundedly. `AccessService.currentVisitors` now means **"entered
today"** (the organization's own calendar day, `startOfTodayUtc`) —
same endpoint/DTO shape, corrected logic — which is what both the admin
access page's "Entradas de hoy" panel and the guard's own log now show.

**Platform super-admin board (post-Phase-7).** `PlatformRole` /
`PLATFORM_SUPER_ADMIN` existed in the schema since Phase 2 but had no
consuming route or UI — a super admin could authenticate but the
frontend had nowhere to send them. `apps/api/src/platform/` is a new,
deliberately separate route family (`/platform/organizations/...`,
guarded by the already-existing `PlatformSuperAdminGuard`/
`@RequirePlatformSuperAdmin()`, which audits every successful access)
giving a **mostly read-only** cross-organization board: every
condominium, its unit/resident/guard counts, and its access log, in one
place (`apps/web/src/app/platform`). It does not manage an individual
organization's settings — that responsibility stays with that
organization's own admin. Every `GET` on `PlatformController` is a thin
delegation to an already-tenant-scoped service
(`OrganizationSettingsService.getDashboardSummary`, `UnitsService.list`,
`AccessService.list`/`currentVisitors`) — no duplicated business logic,
and the existing Phase 3 guarantee that a platform super admin never
implicitly bypasses `/organizations/:organizationId/...` tenant checks
is untouched (see `phase3-authorization.e2e-spec.ts` and
`platform.e2e-spec.ts`).

**Organization onboarding (post-Phase-7).** The board's one write
action: `POST /platform/organizations` creates the `Organization` row
and provisions its first `ORGANIZATION_ADMIN` in a single call, via
`PlatformService.createOrganization` reusing the same
`ProvisioningService.provisionMembership`/activation-token mechanism
resident and guard invites already use — no parallel account-creation
path to keep in sync. Before this, the only way a new organization could
exist at all was `pnpm db:seed`'s hard-coded demo org, which meant
onboarding a real customer required direct database access. A freshly
created organization needs no further initialization to be fully
functional: `OrganizationPolicy` and `NotificationPreference` are both
lazily defaulted (see `organization-policy.util.ts`'s doc comment), and
every dashboard/settings query is count-based, so it degrades to zeros
rather than throwing. The invited admin's activation link surfaces in
the response the same way a resident/guard's does — see
docs/security.md "Admin-controlled provisioning and account
activation."

**Live-ish data, not real-time (post-Phase-7).** The app has no
websocket/SSE/push infrastructure anywhere — every screen fetches once
on mount/navigation, same as every phase before this one. So that a
guard's entry confirmation shows up on the resident/admin/platform
boards without a manual reload, the handful of activity-relevant screens
(guard's entry log, admin dashboard + "Entradas de hoy" panel, resident
dashboard + notification badge, platform board) now poll every ~20s via
a small shared hook (`apps/web/src/lib/use-polling.ts`), paused while
the tab is hidden. Paginated/filtered list views and screens where a
guard is mid-transaction are deliberately left un-polled — refreshing
those out from under an in-progress action or scroll position would be
actively disruptive, not helpful. This is a pragmatic stand-in, not a
long-term real-time architecture; see [Technology stack](#technology-stack)'s
BullMQ row for the kind of infrastructure investment a genuine push
model would need first.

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
    Platform[Platform Board - mostly read-only, cross-org]

    Resident --> API
    Visitor --> API
    Guard --> API
    Admin --> API
    Platform --> API

    API[Backend API - NestJS modular monolith]

    API --> Postgres[(PostgreSQL)]
    API --> Redis[(Redis)]
    API -.-> Queue["Background Jobs - BullMQ (planned, not yet built)"]
    API -.-> Storage["S3-compatible Object Storage (planned, not yet built)"]

    Queue -.-> Notify[Notification Providers]

    GitHub[GitHub main branch]
    CI[GitHub Actions: quality + security + docker-build validation]
    GitHub --> CI
    GitHub -.->|Railway auto-deploy, git-based, no registry| Staging
    Staging -.->|not yet set up| Production
```

The dotted edges above are not live: no code path uses the Redis-backed
job queue or object storage yet (Phase 7's notification dispatch runs
synchronously within the request instead — see "Technology stack"
below), and there is no container-registry push or production
environment. Staging (Railway) deploys directly from a `git push` to
`main` — see [deployment.md](./deployment.md#current-ci-implementation-status-as-of-phase-7)
and [staging-setup.md](./staging-setup.md) for exactly what's wired up
today versus this diagram's target shape.

## Component architecture

```mermaid
flowchart TB
    subgraph apps[apps/]
        web[web - Next.js PWA<br/>Resident / Visitor / Guard / Admin / Platform UIs]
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

| Layer            | Choice                                                  | Rationale                                                                                                                                                                                                                                                                                              |
| ---------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Frontend         | Next.js (App Router), React, TypeScript, Tailwind CSS   | SSR/CSR flexibility for four distinct UIs, mobile-first, PWA-capable                                                                                                                                                                                                                                   |
| Backend          | NestJS, TypeScript                                      | Modular monolith with first-class DI, guards, and interceptors — good fit for centralized authorization policy in Phase 2                                                                                                                                                                              |
| Database         | PostgreSQL + Prisma                                     | Relational integrity for tenant isolation, migrations, and audit data                                                                                                                                                                                                                                  |
| Cache/rate-limit | Redis                                                   | Rate limiting, OTP throttling, short-lived caches — never system of record                                                                                                                                                                                                                             |
| Queue            | BullMQ (Redis-backed) — **not yet implemented**         | Planned for decoupled notification delivery/retries and cleanup jobs once pilot volume justifies it; Phase 7's notification dispatch runs synchronously-but-isolated within the request instead — see [security.md](./security.md#notification-reliability-phase-7-email-channel-removed-post-phase-7) |
| Object storage   | S3-compatible (MinIO locally) — **not yet implemented** | Planned for identity-document uploads via private buckets + signed URLs; no upload endpoint exists yet — `logoUrl` (the only file-like field shipped so far) is a plain URL string, not an upload, see `Organization.logoUrl`'s schema comment                                                         |
| Monorepo tooling | pnpm workspaces + Turborepo                             | Single lockfile, cached/parallelized lint/typecheck/test/build across packages                                                                                                                                                                                                                         |
| Containerization | Docker, Docker Compose                                  | Portable across providers; local dev parity                                                                                                                                                                                                                                                            |
| CI/CD            | GitHub Actions (default) + Jenkinsfile (alternative)    | Spec requires both; only one deploys at a time                                                                                                                                                                                                                                                         |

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
  postgres-init/        First-boot SQL creating the separate test database (docker-compose only)

docs/
  product.md
  architecture.md
  database.md
  security.md
  threat-model.md
  deployment.md
  api.md
  staging-setup.md
  pilot-checklist.md
  demo.md
  device-testing.md
  local-phone-testing.md
  mobile-strategy.md
  MASTER_SPEC.md        Founding engineering spec/prompt — historical, not a living status doc

tests/
  e2e/                  Playwright critical-path suite (Phase 4, extended Phase 5/6/7) — local-only, not yet in CI; see tests/e2e/README.md

.github/workflows/      CI (ci.yml)
Jenkinsfile              Alternative CI/CD reference implementation
docker-compose.yml       Local Postgres + Redis + MinIO
```

`apps/api/src` module additions in Phase 7: `notifications/` (outbox
service, provider abstraction, dev email provider), `common/logging/`
(structured JSON logger, request-logging middleware),
`common/timezone.util.ts` ("today, in this organization's timezone" for
dashboard counts). `organizations/organization-settings.{service,
controller}.ts` and `audit/audit.controller.ts` extend the existing
`OrganizationsModule`/`AuditModule` rather than introducing new
top-level modules. Post-Phase-7, `platform/` is a genuinely new
top-level module (read-only cross-organization board — see above),
thin by design: it imports `OrganizationsModule`, `UnitsModule`, and
`AccessModule` and delegates to their existing services rather than
duplicating any tenant-scoped query.

This matches the structure suggested in the spec, with one intentional
simplification carried from Phase 1: `infrastructure/deployment` and
`.github` top-level casing are deferred until Phase 9/10 actually need
provider-specific deployment manifests. `tests/e2e` was created empty in
Phase 1 and is populated starting Phase 4, once there was a real
user-facing flow (resident invitation creation) worth driving through a
browser — see [tests/e2e/README.md](../tests/e2e/README.md) for why it
isn't wired into CI yet.

## Visitor registration flow (Phase 5)

```mermaid
flowchart LR
    Invitation[Invitation<br/>PENDING_REGISTRATION] -->|visitor opens /i/token,<br/>submits registration form| Registration[Visitor Registration<br/>server re-validates everything]
    Registration -->|find-by-documentLookupHash,<br/>else create| Visitor[Visitor<br/>+ VisitorIdentity]
    Registration -->|records| Consent[ConsentRecord<br/>DATA_PROCESSING, versioned]
    Registration -->|atomic transaction,<br/>invitation claimed first| AccessPass[AccessPass<br/>separate opaque token]
    Registration -.->|transitions| InvitationRegistered[Invitation<br/>REGISTERED]
    AccessPass -->|frontend renders| QR[QR code<br/>/p/token — URL only, no PII]

    style Invitation fill:#e2e8f0
    style InvitationRegistered fill:#dcfce7
    style AccessPass fill:#dbeafe
    style QR fill:#fef9c3
```

**Invitation token ≠ AccessPass token** — the diagram above deliberately
shows two distinct token-bearing artifacts. The invitation's
`registrationTokenHash` (Phase 4) authorizes reaching the registration
form and submitting it exactly once; the `AccessPass`'s own
`tokenHash` (Phase 5) is a freshly generated, unrelated credential that
the QR encodes and that authorizes gate scanning and entry/exit
confirmation as of Phase 6. Neither is derived from the other, and only
their hashes are ever persisted — see
[security.md "AccessPass token & QR strategy"](./security.md#accesspass-token--qr-strategy).

## Entry/exit transaction & concurrency (Phase 6)

The single most safety-critical sequence in the system is confirming entry
against a single-use pass. This is the actual implemented flow (not a
preview) — `apps/api/src/security/security.service.ts`.

```mermaid
sequenceDiagram
    participant V as Visitor QR
    participant G as Guard Scanner
    participant A as Validation API
    participant DB as PostgreSQL

    G->>A: POST /security/gates/:gateId/scan (V's token)
    A->>A: resolve GuardGateAssignment (userId, gateId only)
    A->>DB: SELECT AccessPass by tokenHash
    A-->>G: decision (read-only — never redeems)

    Note over G: Guard Identity Check<br/>(MATCHED / MISMATCH / NOT_PRESENTED)

    G->>A: POST /security/gates/:gateId/entries<br/>(token, identityCheck, idempotencyKey)
    A->>A: re-validate guard/gate, pass status, identity-check policy
    A->>DB: BEGIN
    A->>DB: UPDATE access_passes SET useCount = useCount + 1,<br/>status = CASE WHEN exhausted THEN USED ELSE status END<br/>WHERE id = ... AND status = 'ACTIVE' AND now() BETWEEN validFrom AND validUntil
    alt UPDATE matched a row (won the race)
        A->>DB: INSERT AccessEvent(ENTRY)
        A->>DB: COMMIT
        A->>DB: INSERT AuditEvent(ENTRY_CONFIRMED)
        A-->>G: AUTHORIZED
    else UPDATE matched zero rows (lost the race, or state changed)
        A->>DB: check for a sibling AccessEvent with this idempotencyKey
        alt sibling found (this is a retry of an already-won request)
            A-->>G: AUTHORIZED (original result)
        else no sibling (genuinely denied)
            A->>DB: INSERT AccessEvent(DENIED, reason)
            A->>DB: INSERT AuditEvent(ENTRY_DENIED)
            A-->>G: DENIED
        end
    end
```

Two guards scanning the same single-use pass concurrently serialize on the
row lock the `UPDATE ... WHERE status = 'ACTIVE' ...` statement itself
takes — exactly one request's `UPDATE` matches a row; see
[security.md "Entry transaction & concurrency"](./security.md#entry-transaction--concurrency)
for why this uses a narrowly-scoped raw SQL `UPDATE` (Prisma's query
builder cannot express the conditional `SET status = CASE...END`) instead
of an explicit `SELECT ... FOR UPDATE`, and why the atomic claim must run
_before_ creating the `AccessEvent` row — same "claim first" lesson
learned the hard way in Phase 5's registration transaction. **Scanning
never redeems** — only the second `entries` call, gated behind an
explicit guard confirmation, ever touches `useCount`. **Idempotency**: a
client-generated UUID travels with every confirm-entry/confirm-exit tap;
a retried request (network hiccup, double-tap) that lost the DB race
against its own earlier successful twin is detected via that key and
returns the original success rather than a spurious `USED` denial — see
security.md "Idempotency."

## Development phases

| Phase  | Scope                                                                                                                                                                                                                                   |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0      | Planning: product/architecture/database/security/threat-model docs — done                                                                                                                                                               |
| 1      | Foundation: monorepo, tooling, Postgres/Redis via Docker Compose, Prisma configured, Next.js + NestJS skeletons, health endpoint, CI — done                                                                                             |
| 2      | Authentication, `OrganizationMembership`, RBAC, tenant isolation, sessions/refresh-token rotation — done                                                                                                                                |
| 3      | Units, residents, guards, gates, guard/resident assignments, admin-controlled provisioning + activation, admin UI — done                                                                                                                |
| 4      | Resident invitations, invitation policy, public token resolution, resident UI — done                                                                                                                                                    |
| 5      | Visitor registration and access-pass/QR generation — done                                                                                                                                                                               |
| 6      | Security scanner, QR validation, entry/exit confirmation, concurrency tests — done                                                                                                                                                      |
| 7      | Pilot readiness: current-visitors scale fix, org settings/policy UI, notifications, admin audit/dashboard, PWA/scanner/error-experience hardening, structured logging/security headers/CORS/env validation, demo/pilot docs — done      |
| post-7 | Visitor blocklist admin UI, real email delivery (Resend), vehicle tracking (`Vehicle`/`VisitorVehicle`/`ResidentVehicle`, automatic cross-visit recognition) — done, ahead of Phase 8 since each plugs directly into already-live flows |
| **8**  | **Recurring visitors: `RecurrenceRule`, recurring invitations/passes, timezone-aware daily-window redemption check — current phase, done**                                                                                              |
| 9      | Security hardening                                                                                                                                                                                                                      |
| 10     | Staging pilot, real-device testing                                                                                                                                                                                                      |

Work stops at the end of Phase 8 until explicitly told to continue. Real
physical-device camera testing (iPhone Safari, Android Chrome) remains
outstanding regardless — see
[security.md](./security.md#scanner-hardening-phase-7-review) and
[pilot-checklist.md](./pilot-checklist.md).

## Related documents

- [product.md](./product.md) — users, workflows, MVP scope
- [database.md](./database.md) — data model and ER diagram
- [security.md](./security.md) — authN/authZ, tenant isolation, QR security
- [threat-model.md](./threat-model.md) — threats, impact, mitigation
- [deployment.md](./deployment.md) — environments, CI/CD, rollback
- [api.md](./api.md) — API conventions
- [demo.md](./demo.md) — scripted end-to-end demo walkthrough
- [pilot-checklist.md](./pilot-checklist.md) — pre-pilot operational checklist
