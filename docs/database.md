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

    User ||--o{ SecuritySession : has
    User ||--o{ RefreshToken : has
    Device ||--o{ SecuritySession : used_by

    Visitor ||--o{ ConsentRecord : gives
    Organization ||--o{ DataRetentionRecord : configures

    Organization ||--o{ Notification : sends
    User ||--o{ Notification : receives
```

## Core entities

### User

Represents any authenticated human: platform admin, org admin, resident, or
guard. Visitors are **not** `User` rows for the MVP — they interact only
through invitation/pass tokens.

`id, email, passwordHash, fullName, phone, status (ACTIVE/DISABLED), mfaEnabled, createdAt, updatedAt`

### Organization

A condominium / gated community / apartment complex tenant.

`id, name, slug, status (ACTIVE/SUSPENDED), timezone, defaultLocale, countryCode, createdAt, updatedAt`

### OrganizationMembership

Join table granting a `User` a `role` within an `Organization`. A user may
belong to multiple organizations (e.g. a management company employee) but
every request must resolve role/permissions from this table server-side,
never from client input.

`id, userId, organizationId, role (ORGANIZATION_ADMIN | RESIDENT | SECURITY_GUARD), status, createdAt`

`PLATFORM_SUPER_ADMIN` is a platform-level flag on `User`, not an
organization membership, since it is not scoped to a single tenant.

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

### AuditEvent

`id, organizationId (nullable for platform-level actions), actorType (USER | SYSTEM), actorId (nullable), action, targetType, targetId, timestamp, ipAddress, deviceInfo, requestId, metadata (jsonb, sanitized)`

Append-only; no application role has update/delete permission at the
database-role level, enforced in addition to application-level checks.

### Notification

`id, organizationId, userId, channel (IN_APP | PUSH | WHATSAPP | SMS | EMAIL), type, payload (jsonb), status (PENDING | SENT | FAILED), createdAt, sentAt`

Delivery is abstracted behind a `NotificationProvider` interface so core
business logic never imports a vendor SDK directly.

### OrganizationPolicy

`id, organizationId, requireDocumentNumber, requireDateOfBirth, requirePhone, requireVehiclePlate, requireDocumentPhoto, allowOfflineMode, allowManualOverride, defaultInvitationExpiryMinutes, createdAt, updatedAt`

### Device

`id, organizationId, name, gateId, status (ACTIVE | REVOKED), lastSeenAt, createdAt, revokedAt`

### SecuritySession / RefreshToken

`SecuritySession(id, userId, deviceId (nullable), organizationId (nullable), createdAt, expiresAt, revokedAt)`
`RefreshToken(id, userId, sessionId, tokenHash, createdAt, expiresAt, revokedAt, replacedByTokenId)`

Refresh tokens are rotated on use and stored hashed, never raw. See
[security.md](./security.md).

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

## Phase 1 schema scope

Phase 1 configures Prisma (datasource, generator, migration tooling) and
commits an initial schema containing only what proves the toolchain end to
end without pulling forward Phase 2 business logic:

- `Organization` (minimal fields)
- `User` (minimal fields)
- `HealthCheck` — a trivial model with no product meaning, used solely so
  `/health` can prove a real read/write round trip against Postgres via
  Prisma in Phase 1 CI, without implying auth/multitenancy is implemented.

Every other entity above is added, migrated, and covered by tests in the
phase that actually implements its business logic (Phase 2 for `User`
completion/`OrganizationMembership`, Phase 3 for `Unit`/`Gate`/guard
assignments, Phase 4 for `Invitation`, Phase 5 for `Visitor`/`AccessPass`,
Phase 6 for `AccessEvent`, etc.), keeping migrations reviewable and
schema/docs synchronized instead of landing one large speculative migration.
