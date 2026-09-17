# Database

PostgreSQL is the system of record. Schema is managed exclusively through
Prisma migrations (`prisma migrate`) — `prisma db push` is a local
prototyping tool only and must never be used against staging/production.

This document describes the **full target data model** approved in Phase 0.
Only a subset is materialized as Prisma models in Phase 1 (see
[Phase 1 schema scope](#schema-scope-by-phase)); the rest is implemented
domain-by-domain in Phases 2–8 exactly as documented here, so schema and
docs never drift.

## Conventions

- Every tenant-owned table has a non-nullable `organizationId` with a
  foreign key to `Organization` and a composite/covering index that leads
  with `organizationId`.
- Primary keys are `cuid()`/`uuid()` — never sequential integers exposed
  externally.
- Timestamps are stored as UTC instants, but the actual Postgres column
  type is `timestamp(3) without time zone` (Prisma's default mapping for
  `DateTime`, since no field uses `@db.Timestamptz`) — Prisma's own
  client always reads/writes these correctly as UTC instants, but **raw
  SQL must not compare them against a bare `now()`/`CURRENT_TIMESTAMP`**:
  Postgres evaluates those in the session's configured `TimeZone` (e.g.
  `America/Managua` locally), and casting that to a naive timestamp
  silently shifts it by the zone's UTC offset. Phase 6's atomic
  entry-redemption `UPDATE` (the first raw SQL in this codebase) hit
  exactly this bug during development — see
  [security.md "Entry transaction & concurrency"](./security.md#entry-transaction--concurrency)
  — and now always writes `(now() AT TIME ZONE 'UTC')` instead. Display
  conversion uses the organization's configured timezone (see "Time
  handling" in security.md).
- Raw security tokens (invitation tokens, QR pass tokens, session/refresh
  tokens) are never stored — only a cryptographic hash of the token.
- Soft "delete" for auditable entities is modeled as status/timestamp
  columns (e.g. `revokedAt`), not row deletion.

## Entity-relationship diagram

This diagram is the full **target** model from line 7 above, not a
snapshot of `schema.prisma` today — as of this writing, `Device`,
`BlockedEntity`, and `DataRetentionRecord` below are not yet
materialized as Prisma models (no migration creates their tables).
`Vehicle`/`VisitorVehicle`/`ResidentVehicle` (post-Phase-7) and
`RecurrenceRule` (Phase 8) _are_ now implemented — see their own
sections below. See [Phase 1 schema
scope](#schema-scope-by-phase) and each entity's own description
below, which does correctly distinguish built vs. target.

```mermaid
erDiagram
    Organization ||--o{ OrganizationMembership : has
    Organization ||--o{ Unit : has
    Organization ||--o{ Gate : has
    Organization ||--o| OrganizationPolicy : has
    Organization ||--o{ Device : has
    Organization ||--o{ BlockedEntity : has
    Organization ||--o{ AuditEvent : scopes

    User ||--o{ OrganizationMembership : has
    OrganizationMembership }o--|| Organization : belongs_to

    User ||--o{ ResidentUnitMembership : has
    Unit ||--o{ ResidentUnitMembership : has

    Unit ||--o{ Invitation : source_of
    User ||--o{ Invitation : creates
    User ||--o{ Invitation : revokes
    Organization ||--o{ Invitation : scopes

    Gate ||--o{ GuardGateAssignment : has
    OrganizationMembership ||--o{ GuardGateAssignment : assigned_as_guard

    User ||--o{ ActivationToken : redeems

    Invitation ||--o| Visitor : registers
    Visitor ||--o{ VisitorIdentity : has
    Invitation ||--|| AccessPass : produces

    Organization ||--o{ RecurrenceRule : scopes
    Invitation ||--o| RecurrenceRule : schedules
    AccessPass ||--o| RecurrenceRule : schedules

    AccessPass ||--o{ AccessEvent : generates
    Gate ||--o{ AccessEvent : recorded_at
    Unit ||--o{ AccessEvent : destination
    Visitor ||--o{ AccessEvent : moves_as
    Invitation ||--o{ AccessEvent : traces_to
    User ||--o{ AccessEvent : records_as_guard
    OrganizationMembership ||--o{ AccessEvent : records_as_guard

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

`timezone` — implemented (Phase 4): an IANA identifier, `America/Managua`
by default. Determines how a resident's invitation `validFrom`/
`validUntil` input (entered as organization-local wall-clock time) is
converted to the UTC instant actually stored — see
[security.md](./security.md#time-handling). `slug`, `status`,
`defaultLocale`, and `countryCode` remain target fields, not yet
materialized.

**Phase 7 additions**: `contactEmail`, `contactPhone`, `logoUrl` — all
optional, purely display/contact metadata surfaced through
`/admin/settings`, never used for authorization or tenant identity.
Admin-editable via `PATCH /organizations/:organizationId/settings`
(`OrganizationSettingsService.updateSettings`), which never accepts `id`
or any platform-level field as input. **Changing `timezone` only changes
interpretation/display of future local-time input — it never rewrites
already-stored UTC `DateTime` columns.** Verified by a dedicated
integration test (`organization-settings.e2e-spec.ts`, "changing timezone
only affects future interpretation") that changes an organization's
timezone and asserts an existing `Invitation`'s `validFrom`/`validUntil`
are byte-identical before and after.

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

### Visitor — implemented (Phase 5)

`id, organizationId, fullName, phone (nullable), status (ACTIVE | BLOCKED | ARCHIVED, default ACTIVE), createdAt, updatedAt`

Organization-scoped only — a `Visitor` row is never a cross-tenant
identity, even for the same physical person visiting two different
communities (see "Visitor duplication" below). `dateOfBirth` is
deliberately **not** a `Visitor` column: Phase 5 collects it only when
`OrganizationPolicy.requireVisitorDateOfBirth` is true, but nothing yet
reads it back (no age-gating logic exists), so it isn't persisted at
all rather than stored unused — a concrete instance of "don't collect
fields merely because useful later." `BLOCKED`/`ARCHIVED` are target
values for later phases (Phase 6 gate denial, retention cleanup); Phase
5 never sets anything but `ACTIVE`.

**Visitor duplication**: `VisitorRegistrationService.findOrCreateVisitor`
reuses an existing `Visitor` within the same organization when the
submitted document matches one already on file via
`VisitorIdentity.documentLookupHash` — the _only_ signal ever trusted for
reuse. Names are never used as an identity key: two registrations named
"Juan Pérez" are never assumed to be the same person, and are never
fuzzy-matched. When no document was collected at all (policy doesn't
require one), a fresh `Visitor` is always created — there's no reliable
key to reuse by, and creating one is safer than guessing wrong. On reuse,
`fullName`/`phone` are refreshed to the current registration's
self-reported values (not frozen at whatever was submitted the first
time) — both fields are self-reported/unverified, so surfacing stale data
from an earlier visit would actively mislead the resident/guard reading
the resulting pass, with no offsetting safety benefit.

### VisitorIdentity — implemented (Phase 5)

`id, organizationId, visitorId, documentType (CEDULA | PASSPORT | RESIDENCY_DOCUMENT | OTHER), documentNumberLast4 (nullable), documentLookupHash (nullable), verificationStatus (SELF_REPORTED | DOCUMENT_PRESENTED_AT_GATE | DOCUMENT_IMAGE_SUBMITTED | DOCUMENT_VERIFIED | EXTERNAL_VERIFICATION, default SELF_REPORTED), createdAt, updatedAt`

**No raw or encrypted full document number is stored** — a deliberate
Phase 5 decision, not an oversight. See
[security.md "Document data security"](./security.md#document-data-security)
for the full reasoning; in short: nothing in Phase 5 (or the currently
planned Phase 6) needs to _read back_ the full number, so storing a
retrievable value (even encrypted) would be pure added risk with no
product benefit. Instead:

- `documentNumberLast4` — plaintext, exactly 4 characters, purely a
  masked display hint ("Cédula ••••1234"); never enough to reconstruct
  the full number.
- `documentLookupHash` — `HMAC-SHA-256(IDENTITY_HASH_SECRET, "${organizationId}:${documentType}:${normalizedNumber}")`,
  via `hashIdentityLookup` (`@acceso/security`). A _keyed_ hash, not
  plain `SHA-256(documentNumber)` — document numbers are low-entropy
  (unlike CSPRNG session/invitation tokens), so an unsalted/unkeyed hash
  would be brute-forceable offline from a database dump alone. Folding
  `organizationId` into the HMAC input is defense-in-depth beyond the
  `organizationId` column: the same physical document in two
  organizations can never produce a comparable hash, even if one
  database were ever compared against another.
- Phase 5 only ever writes `verificationStatus: SELF_REPORTED` — a typed
  document number is never treated as "verified"; that requires an
  actual gate-side check that doesn't exist until later phases.

`@@unique([organizationId, documentLookupHash])` — Postgres treats
multiple `NULL`s as distinct under a unique index, so visitors with no
document collected (policy doesn't require one) never spuriously
collide with each other.

### ConsentRecord — implemented (Phase 5)

`id, organizationId, visitorId, invitationId, consentType (PRIVACY_NOTICE | DATA_PROCESSING), policyVersion, acceptedAt, ipAddress (nullable), userAgent (nullable), createdAt`

One row per registration (never updated), recording that the visitor
accepted a specific, versioned consent text at a specific time. Phase 5
records `DATA_PROCESSING` consent as part of the atomic registration
transaction — see
[security.md "Consent"](./security.md#consent). `policyVersion` is a
plain string identifier (`phase5-placeholder-v1` today, see security.md
for why); a real production launch needs the underlying consent copy
reviewed by local counsel before this identifier and its bound text can
be considered legally sufficient — a checkbox alone is not legal
compliance.

### Invitation — implemented (Phase 4; `registeredAt` added Phase 5; `recurrenceRuleId` added Phase 8)

`id, organizationId, unitId, createdByUserId, visitorName, visitorPhone (nullable), vehiclePlate (nullable), type (InvitationType), status (InvitationStatus), validFrom, validUntil, maxUses (nullable), recurrenceRuleId (nullable, unique), registrationTokenHash, registrationTokenExpiresAt, revokedAt (nullable), revokedByUserId (nullable), revocationReason (nullable), registeredAt (nullable), createdAt, updatedAt`

`registeredAt` is set exactly once, inside the atomic registration
transaction (see [security.md "Registration transaction &
concurrency"](./security.md#registration-transaction--concurrency)),
the moment `status` transitions to `REGISTERED`. A registered invitation
is terminal from the _invitation's_ own perspective: it can no longer be
revoked (`InvitationsService.revoke` rejects a `REGISTERED` invitation
with a 409) — what remains revocable is the `AccessPass` it produced,
via a separate endpoint. `visitorName` on the invitation stays exactly
what the resident originally typed even after registration; it is shown
to the registering visitor as context only ("the resident identified you
as…"), never treated as a verified identity — the `Visitor.fullName` the
visitor actually submits is what's authoritative going forward.

`InvitationType` has all 8 target values (`SINGLE_USE | MULTI_USE |
DAY_PASS | DATE_RANGE | RECURRING | DELIVERY | EVENT | SERVICE_WORKER`)
so later phases don't need an enum-widening migration. Phase 4's
`createInvitationSchema` validation (`packages/validation`) initially
accepted only `SINGLE_USE`/`DAY_PASS`; Phase 8 widened it to also accept
`RECURRING` — every other value is still rejected at the API boundary,
not by the schema.

**`RECURRING`** (Phase 8) repurposes `validFrom`/`validUntil` as the
_outer_ date range the schedule applies within (e.g. "Sep 1 to Dec
31"), not a single visit window — the per-visit day/time schedule
itself lives on a linked `RecurrenceRule` row (`recurrenceRuleId`, see
below), never as extra columns on `Invitation` directly. This follows
[MASTER_SPEC.md](./MASTER_SPEC.md)'s explicit constraint to never
create one row per future occurrence: a `RECURRING` invitation still
produces exactly one `Invitation` → one `AccessPass`, exactly like
`DAY_PASS`, with the schedule evaluated fresh against "now" at every
scan/entry — see
[security.md "Recurring redemption window"](./security.md#recurring-redemption-window).

**`InvitationStatus` deliberately stores only three values**
(`PENDING_REGISTRATION | REGISTERED | REVOKED`), not the full
`PENDING | VALID | EXPIRED | REVOKED | USED | REGISTRATION_CLOSED` sketched
in the original Phase 0 draft. `EXPIRED` and "not active yet" are never
persisted — they're derived from `validFrom`/`validUntil` vs. the current
time by `InvitationsService.computeEffectiveStatus`
(`apps/api/src/invitations/invitation-status.util.ts`), a pure function
covered by dedicated unit tests. This avoids a background job to keep
stored status accurate and means there is no window where a row's status
column lags reality. `REGISTERED` is set starting Phase 5 once visitor
registration exists; nothing in Phase 4 transitions an invitation to it.
`VALID`/`USED` are not meaningful states for an _invitation_ at all under
this design — those describe the resulting `AccessPass`, not the
invitation that produced it — so they were dropped rather than carried
forward unused.

**The registration token is stored inline** (`registrationTokenHash` +
`registrationTokenExpiresAt` columns directly on `Invitation`), not in a
separate token table, unlike `RefreshToken`/`ActivationToken`. The
relationship is strict 1:1, the token never rotates, and every query that
needs it is already loading the invitation row — a join table would only
earn its keep if multiple tokens could exist per invitation (e.g. a
resend/regenerate flow), which isn't a requirement here. The token is
generated with the same CSPRNG primitive as `RefreshToken`/
`ActivationToken` (`generateSecureToken`/`hashToken`, `@acceso/security`)
and hashed before storage; the raw token is returned once, in the create
response body — and, unlike `ActivationToken`, in **every** environment
including production, because the resident calling the API is the
invitation's legitimate first recipient (they're the one who shares it
onward), not a third party who can't safely receive a secret through an
API response. See [security.md](./security.md#admin-controlled-provisioning-and-account-activation)
for the contrasting case.

`registrationTokenExpiresAt` is a separate column from `validUntil` (not
just a reuse of it) so a future invitation type could give the
registration link an independent lifetime from the visit window itself
without a schema change; Phase 4's two types set it equal to `validUntil`.

`createdByUserId`/`revokedByUserId` are plain `User` foreign keys, not
`OrganizationMembership` ids — matching `ResidentUnitMembership`'s own
precedent (contrast `GuardGateAssignment`, which references a
membership). Creation-time ownership is proven by requiring an ACTIVE
`ResidentUnitMembership` for `(userId, unitId)` _and_ an ACTIVE
`RESIDENT` `OrganizationMembership` for that organization — two checks,
not one implying the other — resolved in a single query per docs/security.md
"Database safety," never a fetch-by-id-then-check.

### AccessPass — implemented (Phase 5 creation; Phase 6 redemption/exit; `recurrenceRuleId` added Phase 8)

`id, organizationId, invitationId (unique), visitorId, unitId, status (AccessPassStatus), tokenHash (unique), validFrom, validUntil, maxUses (nullable), useCount, recurrenceRuleId (nullable, unique), vehiclePlate (nullable), revokedAt (nullable), revokedByUserId (nullable), revocationReason (nullable), createdAt, updatedAt`

**`invitationId` is `@unique`** — the schema itself enforces "exactly one
`AccessPass` per `Invitation`," which is what makes the concurrent-
registration guarantee provable rather than just tested-for; see
[security.md](./security.md#registration-transaction--concurrency).

**`AccessPassStatus` deliberately stores only three values**
(`ACTIVE | REVOKED | USED`), the same design choice as `InvitationStatus`
above: `EXPIRED` and `NOT_ACTIVE_YET` are never persisted, only computed
from `validFrom`/`validUntil` vs. "now" by
`computeEffectivePassStatus`/`computePassResolutionState`
(`apps/api/src/access-passes/access-pass-status.util.ts`) — covered by
dedicated unit tests across every state and exact time boundary. **As of
Phase 6**, `USED` is written by `SecurityService.confirmEntry`'s atomic
redemption UPDATE — but _only_ when `maxUses` is non-null and has just
been reached (`useCount + 1 >= maxUses`). A `DAY_PASS` (`maxUses = null`)
never becomes `USED` through ordinary entries — see "Single-use vs.
day-pass redemption semantics" below.

`validFrom`/`validUntil`/`maxUses` are copied directly from the
`Invitation` at registration time, not recomputed independently — the
access pass's validity window is defined to be the invitation's visit
window; see [security.md "Time handling"](./security.md#time-handling)
for why no additional conversion happens at copy time. `vehiclePlate`
lives directly on `AccessPass` as a free-text snapshot, deliberately
untouched by the separate `Vehicle`/`VisitorVehicle`/`ResidentVehicle`
recognition registry added post-Phase-7 — see "Vehicle /
VisitorVehicle / ResidentVehicle" below.

**`recurrenceRuleId`** (Phase 8): for a pass created from a `RECURRING`
invitation, `VisitorRegistrationService` copies the invitation's
`RecurrenceRule` into a **fresh, independently-owned row** at
registration time — never a shared reference to the invitation's own
rule — matching the existing "copy `validFrom`/`validUntil`/`maxUses`
verbatim" precedent exactly. When the rule sets `maxVisits`, that value
becomes the pass's own `maxUses` (reusing the exact same
`useCount`/`maxUses` redemption mechanism `SINGLE_USE`/`DAY_PASS`
already use, rather than a parallel counter) — a rule with no
`maxVisits` leaves `maxUses` `null`, unlimited entries within the daily
schedule, same as `DAY_PASS`.

**Token strategy**: `tokenHash` is a **completely separate** credential
from `Invitation.registrationTokenHash` — a fresh CSPRNG token
(`generateSecureToken`/`hashToken`, same primitive as every other token
in this system), generated independently, never derived from or
combable with the invitation token. **Invitation token ≠ AccessPass
token** — the former authorizes _registering_ a visitor; the latter
authorizes _gate scanning and entry/exit confirmation_ as of Phase 6.
Only the hash is ever persisted; the raw token is returned exactly once,
in the registration response body (`passUrl`, embedding the raw token),
and is what the QR code visibly encodes. See
[security.md "AccessPass token & QR strategy"](./security.md#accesspass-token--qr-strategy)
for the full reasoning, including the resulting limitation that a lost
pass link has no recovery path.

**Single-use vs. day-pass redemption semantics** (Phase 6): `useCount`
is incremented by exactly one atomic `UPDATE` per confirmed `ENTRY` —
never by scanning, never by exit. For `SINGLE_USE` (`maxUses = 1`), the
first successful entry sets `useCount = 1` and `status = USED` in the
same statement, so a second, independent confirmation attempt fails
deterministically (`PASS_USED`). For `DAY_PASS` (`maxUses = null`), the
raw SQL's `WHERE ("maxUses" IS NULL OR "useCount" < "maxUses")` and its
`CASE WHEN "maxUses" IS NOT NULL AND ...` both short-circuit on the null
check, so the pass supports unlimited entry/exit cycles within its
validity window and is never marked `USED` by ordinary redemption — a
deliberate rejection of the "fake arbitrary huge `maxUses`" pattern in
favor of a real `null` = unlimited semantics. Exit confirmation never
touches `useCount`/`status` at all — see "AccessEvent" below for how
"currently inside" is derived instead.

### RecurrenceRule — implemented (Phase 8)

`id, organizationId, daysOfWeek (Int[]), startTime, endTime, maxVisits (nullable), createdAt`

One row per `RECURRING` `Invitation` and, independently, one row per
`RECURRING` `AccessPass` (see `recurrenceRuleId` on each above) — never
shared between the two, and never one row per future occurrence (the
[MASTER_SPEC.md](./MASTER_SPEC.md) constraint this whole design follows:
"do not create millions of individual future passes"). `daysOfWeek` is
`0`=Sunday..`6`=Saturday, matching JS `Date.getUTCDay()`/Postgres
`EXTRACT(DOW)` convention. `startTime`/`endTime` are plain `"HH:mm"`
strings in the **organization's own local wall-clock**, deliberately
never converted to a fixed UTC instant client-side the way
`validFrom`/`validUntil` are — a recurring schedule is inherently a
local-time concept ("7am–4pm, Managua time"), re-evaluated fresh
against the organization's timezone on every scan/entry rather than
frozen at creation time. See
[security.md "Recurring redemption window"](./security.md#recurring-redemption-window)
for exactly how that evaluation works inside the atomic redemption
transaction. `maxVisits` (optional) is a separate question from "is now
within today's window" — it caps the _total_ number of entries across
the whole recurring grant, and is copied onto the resulting
`AccessPass.maxUses` at registration time rather than tracked as its
own counter.

### AccessEvent — implemented (Phase 6)

`id, organizationId, visitorId, accessPassId (nullable), invitationId (nullable), unitId, gateId, guardUserId (nullable), guardMembershipId (nullable), eventType (AccessEventType), occurredAt, decisionReason (nullable), identityCheckResult (nullable), vehiclePlate (nullable), metadata (jsonb, nullable), idempotencyKey (nullable), createdAt`

**`AccessEventType` fully implements `ENTRY | EXIT | DENIED`** in Phase 6;
`MANUAL_ENTRY`/`MANUAL_EXIT` exist in the enum (so a later phase's manual
override doesn't need an enum-widening migration) but nothing writes them
yet — an unrestricted manual-entry path would be a de facto bypass
mechanism, which this phase deliberately does not build.

**Append-only through every application API.** No controller exposes an
update or delete path for this table; a correction is a new row, never a
mutation of history. FK behavior is chosen for the same reason:
`accessPassId`/`invitationId` are nullable with `onDelete: SetNull`, and
`guardUserId`/`guardMembershipId` are nullable with `onDelete: SetNull`
(matching `Invitation.revokedByUserId`'s precedent) — an event must never
vanish just because the row it references does, even though nothing in
this codebase actually deletes a `Visitor`/`AccessPass`/`User`/
`OrganizationMembership` today (only deactivates them). `organizationId`/
`visitorId`/`unitId`/`gateId` cascade from their parents, consistent with
every other tenant-owned model in this schema — in practice unreachable
for the same reason.

**`decisionReason`** (`AccessDecisionReason`: `IDENTITY_MISMATCH |
IDENTITY_NOT_PRESENTED | PASS_EXPIRED | PASS_REVOKED | PASS_USED |
OUTSIDE_VALIDITY | OUTSIDE_RECURRING_SCHEDULE | VISITOR_BLOCKED |
GUARD_DENIED | OTHER`) is a
structured, guard-selectable enum — never free text — set only on
`DENIED` events. `OUTSIDE_RECURRING_SCHEDULE` (Phase 8) is kept
distinct from `OUTSIDE_VALIDITY` on purpose: the former means "wrong
day/time within an otherwise-active recurring grant," the latter means
"the pass itself hasn't started yet or has already ended" — a guard
seeing the two sees a different, more actionable fact each time.
`identityCheckResult` (`NOT_REQUIRED | MATCHED |
MISMATCH | NOT_PRESENTED`) records the guard's own physical-document
comparison for an `ENTRY`/`DENIED` event; it is distinct from
`VisitorIdentity.verificationStatus`, which describes how the document
number was originally captured at registration (always `SELF_REPORTED`
today), not a specific gate-side check.

**`idempotencyKey`** is a client-generated UUID, one per confirm-entry or
confirm-exit tap, present only on the resulting `ENTRY`/`EXIT` row (never
on `DENIED` rows, which don't need dedup — see security.md). Uniqueness
is scoped `@@unique([accessPassId, eventType, idempotencyKey])` rather
than globally unique — Postgres treats multiple `NULL`s as distinct
under a unique index, so `DENIED` events (and any future event type that
doesn't supply a key) never collide. This is what makes a retried
network request return the original result instead of racing its own
earlier success into a spurious denial — see
[security.md "Idempotency"](./security.md#idempotency).

**"Currently inside" is derived, never stored.** There is no
`currentlyInside` boolean anywhere in this schema — a visitor's physical
presence is computed from the latest `ENTRY`/`EXIT` `AccessEvent` per
`AccessPass` (see `AccessService.currentVisitors`,
`apps/api/src/access/access.service.ts`), the same "computed from
history, not persisted as fragile duplicated state" philosophy as
`AccessPassStatus`'s `EXPIRED`/`NOT_ACTIVE_YET`.

### Vehicle / VisitorVehicle / ResidentVehicle — implemented (post-Phase-7)

`Vehicle(id, organizationId, plate, description, createdAt)` — unique on
`(organizationId, plate)` — normalizes a plate once per organization;
`VisitorVehicle`/`ResidentVehicle` are join tables (unique on
`(vehicleId, visitorId)`/`(vehicleId, userId)`) associating a vehicle
with a visitor or resident respectively, following
`ResidentUnitMembership`'s own conventions exactly (denormalized
`organizationId`, `@@unique([id, organizationId])` for atomic
tenant-scoped mutations, Cascade deletes — a current-state membership,
not history). Two ways a row gets created: a resident self-registers
their own plate (`POST /me/vehicles`), or a visitor registers with a
plate (`VisitorRegistrationService` calls
`VehiclesService.findOrCreateForVisitor` — fully automatic, no UI of
its own, best-effort after the registration transaction commits, never
allowed to fail an already-successful registration). An admin can also
register one directly (`POST /organizations/:organizationId/vehicles`)
for cases like staff/contractor vehicles.

**Deliberately additive, not a migration**: the free-text `vehiclePlate`
columns already on `Invitation`/`AccessPass`/`AccessEvent` (see those
sections above) are untouched — `AccessEvent` in particular is
append-only history, never mutated. This registry is a separate
recognition layer, not a replacement for those snapshots.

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

### Notification — implemented (Phase 7; `EMAIL` channel removed post-Phase-7)

`id, organizationId, recipientUserId (nullable), recipientVisitorId (nullable, never populated — see below), type (VISITOR_REGISTERED | VISITOR_ENTERED | VISITOR_EXITED | ACCESS_PASS_REVOKED), channel (IN_APP | WHATSAPP), status (PENDING | SENT | FAILED), templateKey, payload (jsonb), scheduledAt (nullable), sentAt (nullable), failedAt (nullable), failureCode (nullable), attemptCount, readAt (nullable), createdAt, updatedAt`

Outbox-pattern: written **after** the triggering business transaction has
already committed (same non-transactional, best-effort-but-never-request-
failing placement as `AuditEvent` — see
[security.md](./security.md#notification-reliability-phase-7-email-channel-removed-post-phase-7)),
then dispatched in a second, separately-failing step
(`NotificationDispatchService`... in practice `NotificationsService`'s own
`dispatch` method). `payload` holds small, structured, non-sensitive
template inputs (visitor first name, gate name, unit label, timestamp) —
never a raw token, never a full document number — and `templateKey`
identifies which message template renders it, so the same row can be
localized (es-NI/en-US) at read time rather than freezing whatever
language was active when the event happened.

`recipientVisitorId` is declared per the original architecture sketch but
**never populated** — visitors have no authenticated session/portal to
read notifications in. It exists so a future visitor-facing notification
doesn't require a schema migration.

**`EMAIL` was removed from this enum entirely** (a real migration, not
just disuse) — a product decision moved everyday resident notifications
to WhatsApp instead of email, since that's the channel residents in
Nicaragua actually use. `WHATSAPP` exists in the channel enum so a
future Meta WhatsApp Business API integration doesn't require another
migration, but no code path creates a `WHATSAPP` row today — see
[product.md](./product.md#notifications-phase-7-email-scope-narrowed-post-phase-7)
for why (no scraping, no unofficial automation; a real integration needs
real, lawfully-obtained API credentials this pilot doesn't have). Email
itself didn't disappear from the codebase — it survives for account
activation only, which never wrote a `Notification` row in the first
place (`ProvisioningService` calls `EmailNotificationProvider` directly;
see security.md).

### NotificationPreference — implemented (Phase 7; `emailEnabled` removed post-Phase-7)

`id, userId (unique), inAppEnabled, visitorRegistered, visitorEntered, visitorExited, createdAt, updatedAt`

One row per **user**, not per organization-membership — a resident
belonging to more than one organization gets one shared set of toggles,
deliberately simple per the "do not build an enormous preference engine"
guidance. A missing row means "use the defaults" (`inAppEnabled: true`),
same convention as a missing `OrganizationPolicy` row. No dedicated
toggle exists for `ACCESS_PASS_REVOKED` — a resident who wants any
notifications at all should always hear about their own pass being
revoked; only `inAppEnabled` gates it. `emailEnabled` was dropped in the
same migration that removed `EMAIL` from `NotificationChannel` above —
not just defaulted off, removed, since email is no longer a notification
channel a resident could ever toggle.

### OrganizationPolicy — implemented (Phase 4 invitation fields + Phase 5 visitor fields + Phase 6 gate field + Phase 8 recurring fields)

`id, organizationId (unique), maxInvitationDurationHours, maxFutureInvitationDays, allowResidentVehiclePlate, allowDayPass, maxActiveInvitationsPerResident, requireVisitorDocument, requireVisitorDateOfBirth, requireVisitorPhone, requireGateIdentityCheck, allowRecurringAccess, maxRecurringDurationDays, maxRecurringVisitsCap, createdAt, updatedAt`

A 1:1 table with `Organization` (not the many-fields settings-engine
sketched in the original Phase 0 draft) — deliberately minimal: exactly
the constraints each phase's feature actually needs, each with a
sensible default. A missing row (no admin UI writes one yet) means "use
these same defaults" — `DEFAULT_ORGANIZATION_POLICY`
(`apps/api/src/common/organization-policy.util.ts`) mirrors the column
defaults exactly, so neither invitation creation nor visitor
registration ever depends on a row existing. This constant, and the
`resolveOrganizationPolicy` function that reads it, were extracted out
of `InvitationsService` (which owned a private copy in Phase 4) in
Phase 5 specifically so both services resolve one shared merged shape,
rather than each maintaining its own subset and defaults.

**Phase 5 defaults**: `requireVisitorDocument = true` (an identity
document is required by default — the MVP's baseline expectation for a
gated community), `requireVisitorDateOfBirth = false`,
`requireVisitorPhone = false` (both opt-in per organization — collected
only if a specific org's policy asks for them, per "don't collect
fields merely because useful later").

**Phase 6 default**: `requireGateIdentityCheck = true` — since
`VisitorIdentity` is never anything stronger than `SELF_REPORTED` in this
system, requiring a guard to physically compare the presented document
by default is the safer choice for the initial Nicaragua gated-community
use case; an organization that trusts QR possession alone can opt out.

`allowResidentVehiclePlate` (Phase 4) is **reused**, not duplicated with
a Phase-5-specific `allowVisitorVehiclePlate` flag, to gate vehicle-plate
collection both at invitation-creation time (Phase 4) and at
registration-editing time (Phase 5) — one policy question ("does this
org care about vehicle plates"), not two near-duplicate ones.
`requireDocumentPhoto`, `allowOfflineMode`, and `allowManualOverride`
remain target fields for later phases — not yet columns today.

**Phase 8 defaults**: `allowRecurringAccess = true` (permissive by
default, consistent with `allowDayPass`'s own default — an admin can
turn it off). `maxRecurringDurationDays = 90` bounds a `RECURRING`
invitation's _outer_ date range independently from
`maxInvitationDurationHours` — the latter stays meaningless for
`RECURRING`, rather than being silently overloaded to mean something
else for one invitation type. `maxRecurringVisitsCap = 500` bounds what
a resident may set `RecurrenceRule.maxVisits` to — the same "never
unbounded" rationale as every other policy field here.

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

### DataRetentionRecord

`id, organizationId, entityType, retentionPeriodDays, lastAppliedAt`

Backs the scheduled cleanup jobs described in [security.md](./security.md).

## Indexing strategy

Every tenant-scoped table is indexed on `organizationId`, and additionally
on the columns the workflow actually filters by:

| Table                    | Indexes                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Unit`                   | `(organizationId, code)` unique, `(id, organizationId)` unique, `(organizationId)`                                                                                                                                                                                                                                                                                                                                                     |
| `Gate`                   | `(organizationId, code)` unique, `(id, organizationId)` unique, `(organizationId)`                                                                                                                                                                                                                                                                                                                                                     |
| `ResidentUnitMembership` | `(unitId, userId)` unique, `(id, organizationId)` unique, `(organizationId)`, `(unitId)`, `(userId)`                                                                                                                                                                                                                                                                                                                                   |
| `GuardGateAssignment`    | `(membershipId, gateId)` unique, `(id, organizationId)` unique, `(organizationId)`, `(gateId)`, `(membershipId)`                                                                                                                                                                                                                                                                                                                       |
| `ActivationToken`        | `(tokenHash)` unique, `(userId)`                                                                                                                                                                                                                                                                                                                                                                                                       |
| `Invitation`             | `(id, organizationId)` unique, `(registrationTokenHash)` unique, `(recurrenceRuleId)` unique, `(organizationId)`, `(unitId)`, `(createdByUserId)`, `(status)`, `(validFrom)`, `(validUntil)`, `(createdAt)`                                                                                                                                                                                                                            |
| `OrganizationPolicy`     | `(organizationId)` unique                                                                                                                                                                                                                                                                                                                                                                                                              |
| `Visitor`                | `(organizationId)`                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `VisitorIdentity`        | `(organizationId, documentLookupHash)` unique, `(organizationId)`, `(visitorId)`                                                                                                                                                                                                                                                                                                                                                       |
| `ConsentRecord`          | `(organizationId)`, `(visitorId)`, `(invitationId)`                                                                                                                                                                                                                                                                                                                                                                                    |
| `RecurrenceRule`         | `(organizationId)`                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `AccessPass`             | `(id, organizationId)` unique, `(invitationId)` unique, `(tokenHash)` unique, `(recurrenceRuleId)` unique, `(organizationId)`, `(visitorId)`, `(unitId)`, `(status)`, `(validUntil)`                                                                                                                                                                                                                                                   |
| `AccessEvent`            | `(accessPassId, eventType, idempotencyKey)` unique, `(organizationId)`, `(visitorId)`, `(accessPassId)`, `(gateId)`, `(unitId)`, `(eventType)`, `(occurredAt)`, `(organizationId, accessPassId, occurredAt)` — the last one added Phase 7 for the original `DISTINCT ON` current-visitors query, superseded post-Phase-7 (see below) but left in place; still a reasonable covering index for `(organizationId, accessPassId)` lookups |
| `BlockedEntity`          | `(organizationId, type, value)`                                                                                                                                                                                                                                                                                                                                                                                                        |
| `AuditEvent`             | `(organizationId, timestamp)`, `(actorId)`, `(targetType, targetId)`                                                                                                                                                                                                                                                                                                                                                                   |
| `OrganizationMembership` | `(userId, organizationId)` unique, `(id, organizationId)` unique                                                                                                                                                                                                                                                                                                                                                                       |
| `Notification`           | `(organizationId)`, `(recipientUserId, readAt)`, `(recipientUserId, status)`                                                                                                                                                                                                                                                                                                                                                           |
| `NotificationPreference` | `(userId)` unique                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `Vehicle`                | `(organizationId, plate)` unique, `(id, organizationId)` unique, `(organizationId)`                                                                                                                                                                                                                                                                                                                                                    |
| `VisitorVehicle`         | `(vehicleId, visitorId)` unique, `(id, organizationId)` unique, `(organizationId)`, `(vehicleId)`, `(visitorId)`                                                                                                                                                                                                                                                                                                                       |
| `ResidentVehicle`        | `(vehicleId, userId)` unique, `(id, organizationId)` unique, `(organizationId)`, `(vehicleId)`, `(userId)`                                                                                                                                                                                                                                                                                                                             |

### "Current visitors" — superseded by "entered today" (post-Phase-7)

**Historical, not current behavior:** `AccessService.currentVisitors` was
originally (Phase 7) a raw, fully-parameterized
`DISTINCT ON ("accessPassId")` query — the only way to express "each
pass's single most recent `ENTRY`/`EXIT` row" without either an unbounded
full-table scan or an application-code window that silently loses history
(the Phase 6 implementation's actual limitation — it looked at only the
most recent 500 org-wide movements). Once exit scanning was removed from
the product post-Phase-7 (see [security.md "Exit scanning — removed
post-Phase-7"](./security.md#exit-scanning--removed-post-phase-7)), a
"most recent movement was ENTRY" query stopped being meaningful — with no
code path left that could ever record an `EXIT`, it would just keep
accumulating every visitor who has ever entered, forever. `currentVisitors`
is now a plain, simpler query: every `ENTRY`/`MANUAL_ENTRY` `AccessEvent`
from the start of the organization's own calendar day
(`startOfTodayUtc`) — no `DISTINCT ON`, no per-pass "latest movement"
logic. See
[security.md](./security.md#admin-access-log--current-visitors) for the
current implementation.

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
- **Phase 4** (`20260815000000_add_invitations`): adds `Invitation`,
  `OrganizationPolicy` (invitation fields only — see above); adds
  `Organization.timezone` (default `America/Managua`). This is the
  schema documented in full above.
- **Phase 5** (`20260816000000_add_visitor_registration`): adds
  `Visitor`, `VisitorIdentity`, `ConsentRecord`, `AccessPass`; adds
  `Invitation.registeredAt` and three `requireVisitor*` columns to
  `OrganizationPolicy`. This is the schema documented in full above.
- **Phase 6** (`20260817000000_add_access_events`): adds `AccessEvent`
  and its three enums (`AccessEventType`, `AccessDecisionReason`,
  `IdentityCheckResult`); adds `OrganizationPolicy.requireGateIdentityCheck`.
  This is the schema documented in full above.
- **Phase 7** (`20260818000000_add_notifications_and_org_settings`): adds
  `Notification` and `NotificationPreference` plus their enums
  (`NotificationType`, `NotificationChannel`, `NotificationStatus`); adds
  `Organization.contactEmail`/`contactPhone`/`logoUrl`; adds the
  `[organizationId, accessPassId, occurredAt]` index to `AccessEvent`
  backing the `DISTINCT ON` current-visitors query. No `OrganizationPolicy`
  columns changed — the Phase 7 policy UI exposes fields that already
  existed since Phase 4–6, it doesn't add new ones.
- **Post-Phase-7** (`20260908174240_add_vehicles`): adds `Vehicle`,
  `VisitorVehicle`, `ResidentVehicle` — no enum changes, no columns on
  any existing table. Ahead of the rest of the originally-planned
  "Phase 8+" batch below, since it plugs directly into the already-live
  visitor-registration and resident-portal flows rather than depending
  on anything else in that batch.
- **Phase 8** (`20260908180500_add_recurring_access`): adds
  `RecurrenceRule`; adds `Invitation.recurrenceRuleId` and
  `AccessPass.recurrenceRuleId` (both nullable, unique — a fresh row
  per side, never shared); adds `AccessDecisionReason.OUTSIDE_RECURRING_SCHEDULE`;
  adds `OrganizationPolicy.allowRecurringAccess`/
  `maxRecurringDurationDays`/`maxRecurringVisitsCap`. This is the schema
  documented in full above.
- **Post-Phase-8** (`20260910180000_scoped_activation`): adds
  `ActivationToken.membershipId`/`revokedAt`/`deliveryStatus`/
  `deliveryError`/`sentAt` — scopes a token to one specific
  `OrganizationMembership` instead of a bare `User`, so a sibling token
  can never activate/hijack a different membership. This is the schema
  documented in full above.
- **Post-Phase-8** (`20260917200000_remove_email_notifications`):
  removes `EMAIL` from `NotificationChannel` and drops
  `NotificationPreference.emailEnabled` — a product decision moved
  everyday resident notifications to WhatsApp (not yet implemented)
  instead of email; email survives only for account activation, which
  never used this enum/column in the first place. This is the schema
  documented in full above.
- **Phase 9+ (remaining)**: `Device`, `BlockedEntity`,
  `DataRetentionRecord`, and the remaining entities below, each
  migrated alongside the business logic that uses them.

Adjustments from the original Phase 0 proposal, made while implementing
Phases 2–4: `PLATFORM_SUPER_ADMIN` is `User.platformRole` (a nullable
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
`InvitationStatus` stores three values, not the six-plus-derived-states
sketched in the original draft (see the `Invitation` section above for
why); `OrganizationPolicy` materialized with only the five
invitation-related fields Phase 4 needs, not the full settings-engine
shape originally sketched.

Adjustments made while implementing Phase 5: `VisitorIdentity` stores no
raw or encrypted full document number at all (`documentNumberLast4` +
`documentLookupHash` only), a stricter position than the original
draft's plain `documentNumber` column — see the `VisitorIdentity`
section above and
[security.md "Document data security"](./security.md#document-data-security).
`AccessPassStatus` stores three values, not the nine-value
`PENDING | ACTIVE | NOT_ACTIVE_YET | EXPIRED | REVOKED | USED |
MAX_USES_REACHED | BLOCKED | INVALID` sketched originally — same
computed-vs-persisted philosophy as `InvitationStatus`. `ConsentRecord`
gained `invitationId` and `userAgent`, and renamed the originally
sketched `textVersion` to `policyVersion` — the implemented shape
captures exactly what
[security.md "Consent"](./security.md#consent) requires to prove which
specific consent text a specific registration accepted.

Adjustments made while implementing Phase 6: `AccessEvent` gained
`invitationId`, `guardMembershipId`, `identityCheckResult`, and
`idempotencyKey` beyond the original draft's `id, organizationId,
visitorId, accessPassId, gateId, guardId, unitId, eventType,
eventTimestamp, decisionReason, vehicleId, metadata, createdAt` sketch —
`guardId` became `guardUserId` + `guardMembershipId` (both nullable,
`SetNull`) so a service-level check can prove a recorded guard action
really came from a `SECURITY_GUARD`-role membership, matching
`GuardGateAssignment`'s own precedent; `eventTimestamp` was renamed
`occurredAt` for consistency with `Invitation`/`AccessPass` field
naming; `vehicleId` was dropped in favor of a plain `vehiclePlate`
string, matching `AccessPass.vehiclePlate` — no `Vehicle` model exists
yet to reference. `idempotencyKey` was not in the original sketch at
all; it exists specifically to make confirm-entry/confirm-exit safe
against mobile-network retries — see
[security.md "Idempotency"](./security.md#idempotency).
