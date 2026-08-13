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
    OrganizationMembership ||--o{ GuardGateAssignment : assigned_as_guard

    User ||--o{ ActivationToken : redeems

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

### Unit — implemented (Phase 3)

`id, organizationId, code, displayName, building (nullable), floor (nullable), unitNumber (nullable), lotNumber (nullable), status (ACTIVE | INACTIVE), createdAt, updatedAt`

Unique constraint on `(organizationId, code)` — a unit code only has to be
unique within its own organization, so two different condominiums may both
have a unit `"12"`. Also `@@unique([id, organizationId])` so mutations can
embed the tenant check directly in the WHERE clause
(`where: { id_organizationId: { id, organizationId } }`) instead of a
fetch-then-check step — see
[Database safety](./security.md#database-safety-tenant-scoped-queries).

### ResidentUnitMembership — implemented (Phase 3)

`id, organizationId, unitId, userId, relationshipType (OWNER | TENANT | FAMILY_MEMBER | AUTHORIZED_OCCUPANT | OTHER), isPrimary (boolean), status (ACTIVE | INACTIVE), createdAt, updatedAt`

A resident may belong to more than one unit (rare but real: multi-unit
owners) via distinct rows unique on `(unitId, userId)`. `organizationId` is
denormalized from `Unit` so tenant filtering is a single indexed column,
and so the service layer can verify the unit and the resident's
`OrganizationMembership` both belong to the same organization before
writing — the FK relations alone don't prevent a caller from pairing a
unit and a user from two different organizations; that check is explicit
application logic (`ResidentsService.assignToUnit`), not implied by the
schema. "Removing" a resident from a unit sets `status = INACTIVE` rather
than deleting the row (preserves history; re-assignment reactivates the
same row via upsert instead of creating a duplicate).

### Gate — implemented (Phase 3)

`id, organizationId, code, name, description (nullable), status (ACTIVE | INACTIVE), createdAt, updatedAt`

Unique constraint on `(organizationId, code)` and `(id, organizationId)`,
same rationale as `Unit`.

### GuardGateAssignment — implemented (Phase 3)

`id, organizationId, membershipId, gateId, status (ACTIVE | INACTIVE), createdAt, updatedAt`

References the guard's `OrganizationMembership` (not `User` directly) so
the same person's memberships in two different organizations can never be
confused, and so a service-level check ("this membership's role is
`SECURITY_GUARD`") proves the assignment is actually a guard assignment
before it's created. Unique on `(membershipId, gateId)`; removal sets
`status = INACTIVE` rather than deleting, same as
`ResidentUnitMembership`.

### ActivationToken — implemented (Phase 3)

`id, userId, tokenHash, createdAt, expiresAt, usedAt (nullable)`

Backs admin-controlled user provisioning (see
[security.md](./security.md#admin-controlled-provisioning-and-account-activation)):
when an org admin creates a resident or guard whose email doesn't already
have a `User`, the new `User.passwordHash` is left `null` and a
one-time `ActivationToken` is issued so the person can set their own
password via `POST /api/v1/auth/activate`. Only the SHA-256 hash is
stored; the raw token is returned solely in the provisioning API response,
and only when `NODE_ENV !== 'production'` — see security.md. Claiming a
token is an atomic `updateMany({ where: { id, usedAt: null } })`, the same
race-safe pattern used for refresh-token rotation, so two concurrent
activation attempts with the same token can't both succeed.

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

| Table                    | Indexes                                                                                                          |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `Unit`                   | `(organizationId, code)` unique, `(id, organizationId)` unique, `(organizationId)`                               |
| `Gate`                   | `(organizationId, code)` unique, `(id, organizationId)` unique, `(organizationId)`                               |
| `ResidentUnitMembership` | `(unitId, userId)` unique, `(id, organizationId)` unique, `(organizationId)`, `(unitId)`, `(userId)`             |
| `GuardGateAssignment`    | `(membershipId, gateId)` unique, `(id, organizationId)` unique, `(organizationId)`, `(gateId)`, `(membershipId)` |
| `ActivationToken`        | `(tokenHash)` unique, `(userId)`                                                                                 |
| `Invitation`             | `(organizationId, status)`, `(tokenHash)` unique                                                                 |
| `AccessPass`             | `(organizationId, status)`, `(tokenHash)` unique, `(validUntil)`                                                 |
| `AccessEvent`            | `(organizationId, eventTimestamp)`, `(gateId, eventTimestamp)`, `(visitorId)`                                    |
| `BlockedEntity`          | `(organizationId, type, value)`                                                                                  |
| `AuditEvent`             | `(organizationId, timestamp)`, `(actorId)`, `(targetType, targetId)`                                             |
| `OrganizationMembership` | `(userId, organizationId)` unique, `(id, organizationId)` unique                                                 |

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
- **Phase 3** (`20260814000000_add_residential_structure`): adds `Unit`,
  `ResidentUnitMembership`, `Gate`, `GuardGateAssignment`,
  `ActivationToken`; makes `User.passwordHash` nullable (admin-provisioned,
  not-yet-activated accounts); adds `@@unique([id, organizationId])` to
  `Unit`, `Gate`, `ResidentUnitMembership`, `GuardGateAssignment`, and
  `OrganizationMembership` for atomic tenant-scoped mutations. This is the
  schema documented in full above.
- **Phase 4+**: `Invitation` (Phase 4), `Visitor`/`AccessPass` (Phase 5),
  `AccessEvent` (Phase 6), and the remaining entities below, each migrated
  alongside the business logic that uses them.

Adjustments from the original Phase 0 proposal, made while implementing
Phases 2–3: `PLATFORM_SUPER_ADMIN` is `User.platformRole` (a nullable
enum), not a separate flag field; refresh-token rotation tracks reuse via
the owning `Session` rather than a `replacedByTokenId` linked list;
`ResidentUnitMembership`'s relationship field is `relationshipType`
(`OWNER | TENANT | FAMILY_MEMBER | AUTHORIZED_OCCUPANT | OTHER`) plus a
separate `isPrimary` boolean, not the two-value `role` originally sketched
— condominium residents are more often owners/tenants/family than a flat
"primary vs. household member" split, and `isPrimary` still answers "who's
the main contact for this unit" independently of the relationship type.
`GuardGateAssignment` references the guard's `OrganizationMembership`
(`membershipId`), not `User` directly, so a service-level check can prove
the assignment is actually a guard-role membership before it's created.
