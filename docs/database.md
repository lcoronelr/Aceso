# Database

PostgreSQL is the system of record. Schema is managed exclusively through
Prisma migrations (`prisma migrate`) — `prisma db push` is a local
prototyping tool only and must never be used against staging/production.

This document describes the **full target data model** approved in Phase 0.
Only a subset is materialized as Prisma models in Phase 1 (see
[Phase 1 schema scope](#phase-1-schema-scope)); the rest is implemented
domain-by-domain in Phases 2–8 exactly as documented here, so schema and
docs never drift.

## Conventions

- Every tenant-owned table has a non-nullable `organizationId` with a
  foreign key to `Organization` and a composite/covering index that leads
  with `organizationId`.
- Primary keys are `cuid()`/`uuid()` — never sequential integers exposed
  externally.
- Timestamps are stored in UTC (`timestamptz`); display conversion uses the
  organization's configured timezone.
- Raw security tokens (invitation tokens, QR pass tokens, session/refresh
  tokens) are never stored — only a cryptographic hash of the token.
- Soft "delete" for auditable entities is modeled as status/timestamp
  columns (e.g. `revokedAt`), not row deletion.

## Entity-relationship diagram

```mermaid
erDiagram
    Organization ||--o{ OrganizationMembership : has
    Organization ||--o{ Unit : has
    Organization ||--o{ Gate : has
    Organization ||--o{ OrganizationPolicy : has
    Organization ||--o{ Device : has
    Organization ||--o{ BlockedEntity : has
    Organization ||--o{ AuditEvent : scopes

    User ||--o{ OrganizationMembership : has
    OrganizationMembership }o--|| Organization : belongs_to

    User ||--o{ ResidentUnitMembership : has
    Unit ||--o{ ResidentUnitMembership : has

    Unit ||--o{ Invitation : source_of
    User ||--o{ Invitation : creates

    Gate ||--o{ GuardGateAssignment : has
    User ||--o{ GuardGateAssignment : assigned_as_guard

    Invitation ||--o| Visitor : registers
    Visitor ||--o{ VisitorIdentity : has
    Invitation ||--|| AccessPass : produces

    AccessPass ||--o{ AccessEvent : generates
    Gate ||--o{ AccessEvent : recorded_at
    Unit ||--o{ AccessEvent : destination

    Visitor ||--o{ VisitorVehicle : has
    User ||--o{ ResidentVehicle : has
    Vehicle ||--o{ VisitorVehicle : linked
    Vehicle ||--o{ ResidentVehicle : linked

    User ||--o{ Session : has
    Session ||--o{ RefreshToken : has
    User ||--o{ RefreshToken : has
    Device ||--o{ Session : used_by

    User ||--o{ AuditEvent : acts_as
    Organization ||--o{ AuditEvent : scopes

    Visitor ||--o{ ConsentRecord : gives
    Organization ||--o{ DataRetentionRecord : configures

    Organization ||--o{ Notification : sends
    User ||--o{ Notification : receives
```

## Core entities

### User — implemented (Phase 2)

Represents any authenticated human: platform admin, org admin, resident, or
guard. Visitors are **not** `User` rows for the MVP — they interact only
through invitation/pass tokens.

`id, email, passwordHash, fullName, status (ACTIVE | DISABLED), platformRole (PLATFORM_SUPER_ADMIN | null), createdAt, updatedAt`

`phone` and MFA support are deferred; nothing in Phase 2 depends on them.

### Organization

A condominium / gated community / apartment complex tenant.

`id, name, slug, status (ACTIVE/SUSPENDED), timezone, defaultLocale, countryCode, createdAt, updatedAt`

### OrganizationMembership — implemented (Phase 2)

Join table granting a `User` a `role` within an `Organization`. A user may
belong to multiple organizations (e.g. a management company employee) but
every request must resolve role/permissions from this table server-side,
never from client input. See [security.md](./security.md#authorization) for
exactly how a route's `:organizationId` is resolved against this table.

`id, userId, organizationId, role (ORGANIZATION_ADMIN | RESIDENT | SECURITY_GUARD), status (ACTIVE | DISABLED), createdAt, updatedAt`

Unique constraint on `(userId, organizationId)`; indexed on both `userId`
and `organizationId` individually for the two access patterns ("this
user's memberships" and "this org's members").

`PLATFORM_SUPER_ADMIN` is `User.platformRole`, not an organization
membership, since it is not scoped to a single tenant.

### Unit

`id, organizationId, code, displayName, building, floor, unitNumber, lotNumber, status, createdAt, updatedAt`

Unique constraint on `(organizationId, code)`.

### ResidentUnitMembership

`id, userId, unitId, organizationId, role (PRIMARY | HOUSEHOLD_MEMBER), createdAt`

A resident may belong to more than one unit (rare but real: multi-unit
owners). `organizationId` is denormalized here to keep tenant filtering a
single indexed column on every query.

### Gate

`id, organizationId, name, description, status, createdAt, updatedAt`

### GuardGateAssignment

`id, guardUserId, gateId, organizationId, createdAt, revokedAt`

### Visitor

A person, not necessarily tied to a single invitation across time. Repeat
visitors (e.g. a regular delivery driver) can be recognized organization-wide
via a normalized identity match, but the MVP treats a `Visitor` as scoped to
one `Invitation` unless explicitly linked by recurring-access design in
Phase 8.

`id, organizationId, fullName, phone, createdAt, updatedAt`

### VisitorIdentity

`id, visitorId, documentType (CEDULA | PASSPORT | RESIDENCY_DOCUMENT | OTHER), documentNumber, dateOfBirth (nullable), verificationStatus (SELF_REPORTED | DOCUMENT_PRESENTED_AT_GATE | DOCUMENT_IMAGE_SUBMITTED | DOCUMENT_VERIFIED | EXTERNAL_VERIFICATION), createdAt`

Document number is stored only when the organization's policy requires it
and is treated as sensitive (see [security.md](./security.md)).

### Invitation

`id, organizationId, unitId, createdByUserId, type (SINGLE_USE | MULTI_USE | DAY_PASS | DATE_RANGE | RECURRING | DELIVERY | EVENT | SERVICE_WORKER), visitorNameHint, tokenHash, status (PENDING | VALID | EXPIRED | REVOKED | USED | REGISTRATION_CLOSED), validFrom, validUntil, maxUses, note, vehiclePlateHint, createdAt, updatedAt, revokedAt, revokedBy`

The registration token is generated with a CSPRNG, hashed before storage,
and never re-derivable from the hash. See [security.md](./security.md) for
the exact primitive.

### AccessPass

`id, organizationId, invitationId, visitorId, tokenHash, status (PENDING | ACTIVE | NOT_ACTIVE_YET | EXPIRED | REVOKED | USED | MAX_USES_REACHED | BLOCKED | INVALID), validFrom, validUntil, maxUses, useCount, revokedAt, revokedBy, createdAt, updatedAt`

Pass-state transitions are computed by a single centralized domain service
(Phase 5/6), never duplicated in controllers.

### AccessEvent

`id, organizationId, visitorId, accessPassId (nullable), gateId, guardId, unitId, eventType (ENTRY | EXIT | DENIED | MANUAL_ENTRY | MANUAL_EXIT), eventTimestamp, decisionReason, vehicleId (nullable), metadata (jsonb), createdAt`

Append-only. No update/delete path is exposed to any role; corrections are
new rows referencing the original event in `metadata`.

### Vehicle / VisitorVehicle / ResidentVehicle

`Vehicle(id, organizationId, plate, description, createdAt)` normalizes a
plate once per organization; `VisitorVehicle` and `ResidentVehicle` are join
tables associating a vehicle with a visitor or a resident respectively, so
the same physical vehicle can be recognized across multiple visits without
duplicating plate data.

### BlockedEntity

`id, organizationId, type (VISITOR_IDENTITY | DOCUMENT_NUMBER | VEHICLE_PLATE), value, reason, createdBy, createdAt, removedAt, removedBy`

Never queryable across organizations.

### AuditEvent — implemented (Phase 2)

`id, organizationId (nullable for platform-level actions), actorType (USER | SYSTEM), actorId (nullable), action, targetType (nullable), targetId (nullable), createdAt, ipAddress (nullable), requestId (nullable), metadata (jsonb, sanitized, nullable)`

Append-only; no application role has an update/delete path exposed to it —
enforced today at the application layer (no such endpoint exists), with a
database-role-level grant restriction planned for Phase 9. Indexed on
`(organizationId, createdAt)`, `actorId`, and `(targetType, targetId)` for
the query patterns an audit log actually needs: "this org's recent
activity," "this actor's history," "this record's history."

### Notification

`id, organizationId, userId, channel (IN_APP | PUSH | WHATSAPP | SMS | EMAIL), type, payload (jsonb), status (PENDING | SENT | FAILED), createdAt, sentAt`

Delivery is abstracted behind a `NotificationProvider` interface so core
business logic never imports a vendor SDK directly.

### OrganizationPolicy

`id, organizationId, requireDocumentNumber, requireDateOfBirth, requirePhone, requireVehiclePlate, requireDocumentPhoto, allowOfflineMode, allowManualOverride, defaultInvitationExpiryMinutes, createdAt, updatedAt`

### Device

`id, organizationId, name, gateId, status (ACTIVE | REVOKED), lastSeenAt, createdAt, revokedAt`

### Session / RefreshToken — implemented (Phase 2)

`Session(id, userId, createdAt, expiresAt, revokedAt (nullable), ipAddress (nullable), userAgent (nullable))`
`RefreshToken(id, sessionId, userId, tokenHash, createdAt, expiresAt, revokedAt (nullable))`

Named `Session` rather than the `SecuritySession` proposed in Phase 0's
draft — the `deviceId` link deferred until `Device` exists (Phase 6).
Refresh tokens are rotated on use and stored hashed, never raw; reuse of an
already-rotated token revokes the entire owning `Session` (and therefore
all its refresh tokens) in one step rather than tracking a
`replacedByTokenId` chain — simpler, and every bit as auditable via
`AuditEvent`. See [security.md](./security.md#authentication).

### ConsentRecord

`id, visitorId, organizationId, consentType (PRIVACY_NOTICE | DATA_PROCESSING), acceptedAt, ipAddress, textVersion`

### DataRetentionRecord

`id, organizationId, entityType, retentionPeriodDays, lastAppliedAt`

Backs the scheduled cleanup jobs described in [security.md](./security.md).

## Indexing strategy

Every tenant-scoped table is indexed on `organizationId`, and additionally
on the columns the workflow actually filters by:

| Table                    | Indexes                                                                       |
| ------------------------ | ----------------------------------------------------------------------------- |
| `Unit`                   | `(organizationId, code)` unique                                               |
| `Invitation`             | `(organizationId, status)`, `(tokenHash)` unique                              |
| `AccessPass`             | `(organizationId, status)`, `(tokenHash)` unique, `(validUntil)`              |
| `AccessEvent`            | `(organizationId, eventTimestamp)`, `(gateId, eventTimestamp)`, `(visitorId)` |
| `BlockedEntity`          | `(organizationId, type, value)`                                               |
| `AuditEvent`             | `(organizationId, timestamp)`, `(actorId)`, `(targetType, targetId)`          |
| `OrganizationMembership` | `(userId, organizationId)` unique                                             |

## Schema scope by phase

The schema is added incrementally, phase by phase, so every migration
corresponds to real business logic landing in the same change rather than
one large speculative migration:

- **Phase 1** (`20260101000000_init`): `Organization` (minimal fields),
  `User` (minimal fields), `HealthCheck` — a trivial model with no product
  meaning, used solely so `/health/ready` can prove a real read/write round
  trip against Postgres via Prisma in CI, without implying auth/
  multitenancy is implemented.
- **Phase 2** (`20260813000000_add_auth_and_membership`): `User` gains
  `passwordHash`, `status`, `platformRole`; adds `OrganizationMembership`,
  `Session`, `RefreshToken`, `AuditEvent`. This is the schema documented in
  full below and matches [security.md](./security.md)'s authentication
  design exactly — `PlatformRole`/`OrganizationRole`/`MembershipStatus`/
  `UserStatus` are real enums, not the placeholder inline notes in earlier
  drafts of this document.
- **Phase 3+**: `Unit`/`Gate`/guard assignments (Phase 3), `Invitation`
  (Phase 4), `Visitor`/`AccessPass` (Phase 5), `AccessEvent` (Phase 6), and
  the remaining entities below, each migrated alongside the business logic
  that uses them.

Two adjustments from the original Phase 0 proposal, made while implementing
Phase 2: `PLATFORM_SUPER_ADMIN` is `User.platformRole` (a nullable enum),
not a separate flag field, and refresh-token rotation tracks reuse via the
owning `Session` rather than a `replacedByTokenId` linked list — reusing an
already-rotated token revokes the whole session in one step, which is
simpler and equally auditable.
