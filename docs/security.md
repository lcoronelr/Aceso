# Security

Acceso controls access to physical residential environments and processes
personal data. Security is core functionality, not an add-on. This document
explains the mechanisms; see [threat-model.md](./threat-model.md) for
threat-by-threat analysis.

> **Phase 6 status:** authentication, `OrganizationMembership`-based
> authorization, tenant isolation, admin-controlled user provisioning/
> activation, the units/residents/gates/guards authorization model
> (Phase 3), resident-created invitation tokens, enumeration-safe public
> token resolution, server-enforced invitation policy, and
> organization-timezone-aware time handling (Phase 4), visitor
> registration, keyed-HMAC document identity lookup, versioned consent
> recording, and atomic access-pass creation (Phase 5), plus — as of
> Phase 6 — guard authorization derived server-side from
> `GuardGateAssignment`, read-only QR scanning, an atomic/idempotent
> entry-confirmation transaction, exit processing, a tenant-scoped admin
> access log, and a "currently inside" view, are implemented and covered
> by automated tests (`apps/api/test/auth.e2e-spec.ts`,
> `apps/api/test/tenant-isolation.e2e-spec.ts`,
> `apps/api/test/units.e2e-spec.ts`, `apps/api/test/gates.e2e-spec.ts`,
> `apps/api/test/residents.e2e-spec.ts`, `apps/api/test/guards.e2e-spec.ts`,
> `apps/api/test/phase3-authorization.e2e-spec.ts`,
> `apps/api/test/invitations.e2e-spec.ts`,
> `apps/api/test/visitor-registration.e2e-spec.ts`,
> `apps/api/test/access-passes.e2e-spec.ts`,
> `apps/api/test/security.e2e-spec.ts`,
> `apps/api/test/access-log.e2e-spec.ts`). Offline/degraded validation,
> gate hardware integration, automatic gate opening, dynamic rotating
> QR, file uploads, retention jobs, and the observability items not yet
> built are still target design for their respective later phases,
> called out inline below.

## Authentication

- Residents/admins/guards authenticate with email + password against
  `POST /api/v1/auth/login`. Passwords are hashed with **argon2id**
  (`@acceso/security`, OWASP-baseline parameters — never plaintext, never
  reversible encryption).
- An unknown email still runs a real argon2 verification against a
  precomputed dummy hash (`getDummyPasswordHash`), so response timing
  doesn't reveal whether an address is registered; the error response is
  identical (`AUTH_INVALID_CREDENTIALS`) for a wrong password and an
  unknown email.
- A disabled account (`User.status = DISABLED`) is rejected at login with a
  distinct `AUTH_ACCOUNT_DISABLED` code, even with the correct password.
- Architecture leaves room for passkeys (WebAuthn) and MFA (TOTP) later —
  `AuthService`/`AuthController` are the seam where an additional factor
  would slot in — without requiring a schema rewrite of `Session`.
- Guards authenticate with the same real email+password credential as
  every other role; there is no separate shared-PIN login path. A short
  numeric re-auth layered **on top of** an already-established session
  remains future scope, never a first-factor login.
- A login session is a `Session` row plus a short-lived (15 minute) HS256
  access-token JWT (`{ sub: userId, sid: sessionId }` only — no role/org
  claims, see [Authorization](#authorization)) and a rotating opaque
  refresh token (`RefreshToken`, hashed at rest with SHA-256, single-use).
  Reusing an already-rotated refresh token revokes the whole session
  immediately and is audited as `REFRESH_TOKEN_REUSE_DETECTED`.
- No long-term secret is stored in `localStorage`. The access token is
  returned in the JSON response body for the client to hold in memory;
  the refresh token is set via an `HttpOnly`, `SameSite=Strict` cookie
  (`Secure` in production) scoped to the `/api/v1/auth` path only.
- Login is rate-limited per IP + normalized email; refresh is limited per
  session, with separate limits for invalid tokens — see
  [Rate limiting](#rate-limiting) and
  [Refresh rate limiting](#refresh-rate-limiting).
- Forgotten passwords are recovered with an emailed single-use link that
  never reveals whether an address has an account, and completing it
  signs the account out everywhere — see
  [Password recovery](#password-recovery).
- `POST /api/v1/auth/logout` revokes the current session; because
  `JwtAuthGuard` re-checks the `Session` row (not just the JWT's
  signature/expiry) on every request, revocation is immediate — an
  already-issued, still-unexpired access token stops working the instant
  its session is revoked. `POST /api/v1/auth/logout-all` revokes every
  session for the user.
- There is no public self-registration endpoint. Only
  `login`/`logout`/`logout-all`/`refresh`/`me`/`activate`/`password-reset/*` exist under
  `/api/v1/auth`; provisioning users (and granting `OrganizationMembership`
  roles) is an admin-controlled action, not something a client can request
  for itself — see [Authorization](#authorization) and
  [Admin-controlled provisioning](#admin-controlled-provisioning-and-account-activation).

## Authorization

- Authentication answers "who is this." Authorization answers "what may
  this identity do, to which organization's data." They are always checked
  separately, and role/membership is **always re-resolved from the
  database per request** — never trusted from a JWT claim, which could go
  stale the moment a membership or role changes.
- **`organizationId` is never trusted from client input for authorization
  decisions.** `OrganizationRolesGuard` reads `:organizationId` from the
  route purely as a lookup key into the caller's own
  `OrganizationMembership` rows
  (`findFirst({ userId, organizationId, status: 'ACTIVE' })`); if that
  returns nothing, the request is denied regardless of whether the
  organization or the referenced resource actually exists. A malicious or
  mistaken organization id can therefore never resolve to anything but the
  caller's own real memberships.
- Authorization is centralized in reusable guards
  (`apps/api/src/common/guards/`) and decorators (`@Public()`, `@Roles()`,
  `@RequirePlatformSuperAdmin()`), not scattered role checks in
  controllers, and not implemented by hiding UI buttons.
  `JwtAuthGuard` is registered globally (`APP_GUARD`) so every route
  requires a valid session **unless** explicitly marked `@Public()` —
  fail-closed by default.
- **Platform super admin does not automatically bypass tenant checks.** A
  `PLATFORM_SUPER_ADMIN` has no `OrganizationMembership` row by design
  (see [database.md](./database.md)), so `OrganizationRolesGuard` denies
  them on ordinary tenant routes exactly like anyone else without a
  membership. Cross-tenant platform access requires the separate, explicit
  `@RequirePlatformSuperAdmin()` pathway, and every successful use of it is
  audited (`PLATFORM_ADMIN_SENSITIVE_ACCESS`) — there is intentionally no
  silent bypass.
- Authorization supports both **role** (`@Roles('ORGANIZATION_ADMIN')`,
  checked against the resolved membership) and **resource ownership**
  (e.g. a resident may fetch their own `OrganizationMembership` detail row
  but not another member's; an org admin may fetch any row in their own
  org) — enforced at the service/query level
  (`apps/api/src/organizations/members.service.ts`), not only in the
  guard.
- Guard-to-gate scoping (`GuardGateAssignment`) is implemented as of
  Phase 3, generalizing the same role/ownership pattern: an
  `ORGANIZATION_ADMIN` may create gates and assign/remove any guard within
  their organization; a `SECURITY_GUARD` may only read their own
  membership and assigned gates (`GET /api/v1/me/gates`) — they cannot
  list other guards, create gates, or modify assignments. Likewise a
  `RESIDENT` may only read their own unit memberships
  (`GET /api/v1/me/units`) — they cannot list other residents or modify
  units. Both are enforced at the service/query level
  (`residents.service.ts`, `guards.service.ts`, `me.service.ts`), scoped
  by `userId` from the authenticated session, never a client-supplied id.

### Database safety: tenant-scoped queries

Every query that reads or writes a tenant-owned row embeds the
organization check **in the query itself** — never a `findUnique` by `id`
followed by an application-level "does this belong to the caller's org"
check performed on the result. Two patterns are used, depending on
whether the mutation needs to filter on anything beyond the primary key:

- **Composite unique key.** `Unit`, `Gate`, `ResidentUnitMembership`,
  `GuardGateAssignment`, and `OrganizationMembership` each have
  `@@unique([id, organizationId])`, so an update/delete can target
  `where: { id_organizationId: { id, organizationId } }` — a row from
  another organization simply doesn't match the WHERE clause; there is no
  window where a row is fetched, "found," and then trusted before the
  tenant is verified.
- **`updateMany` with the extra filter in WHERE.** Where a mutation also
  needs to assert something a composite unique key doesn't cover — e.g.
  "this membership's role is `RESIDENT`" before changing its status — the
  filter is added to `updateMany`'s `where` instead of read-then-check:
  `updateMany({ where: { id, organizationId, role: 'RESIDENT' }, data: {...} })`.
  A zero-row result (membership doesn't exist, belongs to another org, or
  isn't a resident membership) is indistinguishable from "not found" to
  the caller, and is treated as a 404, never a partial success.

This rule applies uniformly regardless of role — an `ORGANIZATION_ADMIN`
operating within their own organization still can't mutate another
organization's `Unit` by id, because the query for that `Unit` never
matches in the first place.

### Admin-controlled provisioning and account activation

There is no public "create your own account" flow. An `ORGANIZATION_ADMIN`
provisions a resident or guard with just a name, email, and role
(`ProvisioningService.provisionMembership`). The platform super admin
uses this exact same method — same activation-token mechanism, same
audit events — to provision an organization's first `ORGANIZATION_ADMIN`
when creating a new organization (`POST /platform/organizations`); the
role is hard-coded by the calling controller in both cases, never taken
from client input, so this still never becomes a path to grant
`PLATFORM_SUPER_ADMIN` or an arbitrary role. The description below
applies to both call sites **except one deliberate difference**: for
`POST /platform/organizations`, `PlatformService.createOrganization`
checks for an existing `User` with the given admin email _before_
calling `provisionMembership` at all, and rejects with
`ORGANIZATION_ADMIN_EMAIL_EXISTS` (409) if one is found — no
organization is created, no membership is added. Onboarding a new
organization is expected to create a dedicated identity for its admin;
silently attaching admin access for an unrelated org onto whichever
account happens to already hold that email would both misattribute the
admin's name/identity (the account's existing name, not what the super
admin typed) and let a super admin unintentionally grant
`ORGANIZATION_ADMIN` over a condo to someone already holding an
unrelated role elsewhere. See `OrganizationAdminEmailExistsException`.

For a resident or guard, the identity-reuse behavior below is intended
(the same real person can legitimately hold a resident role in one
condo and a guard role in another, sharing one login) and remains
unchanged:

- If a `User` with that email already exists, a new
  `OrganizationMembership` is created for the existing user (their
  password is unchanged) — a `ConflictException` is raised instead if an
  **active** membership for that user in that organization already
  exists, so provisioning can't silently duplicate or re-grant a role.
- If no `User` exists for that email, a new `User` is created with
  `passwordHash = null` (cannot log in yet) and a one-time
  `ActivationToken` is issued: a CSPRNG token is generated
  (`generateSecureToken`), only its SHA-256 hash is persisted, and the raw
  token is returned **once**, in the provisioning API response body only.
- The admin cannot request `PLATFORM_SUPER_ADMIN` through this path — the
  provisioning DTOs only accept `RESIDENT`/`SECURITY_GUARD`, and there is
  no endpoint that grants or changes `platformRole`. Provisioning an
  existing user only ever **adds** a membership; it never silently
  changes an existing membership's role.
- `POST /api/v1/auth/activate` (public, rate-limited) accepts the raw
  token + a new password. The claim is atomic —
  `updateMany({ where: { id, usedAt: null }, data: { usedAt: now } })` —
  the same race-safe pattern as refresh-token rotation, so two concurrent
  activation attempts with the same token can't both succeed. An
  already-used, expired, or unknown token is rejected with
  `AUTH_ACTIVATION_TOKEN_INVALID`. On success the user's `passwordHash` is
  set and `USER_ACTIVATED` is audited.
- **The raw activation token/URL is always included in the
  provisioning API response, in every environment, including
  production** — even now that real email delivery exists (see "Real
  email delivery" below). This was previously gated behind `NODE_ENV !==
'production'`, but that left provisioning completely non-functional in
  any real deployment — confirmed live on staging, where an admin who
  provisioned a resident had no way to get them an activation link at
  all, before any provider existed. It stays included on purpose even
  post-email: the email send is best-effort (caught and logged, never
  thrown — see `ProvisioningService.sendActivationEmail`), so the raw
  link remains the guaranteed fallback if delivery fails or no provider
  is configured for that environment. The response is only ever visible
  to the authenticated admin (an `ORGANIZATION_ADMIN` for a
  resident/guard, the `PLATFORM_SUPER_ADMIN` for a new organization's
  first admin) who just performed the provisioning — the same trust
  boundary that already lets them see and edit everything else they
  just created. The raw token is never written to `AuditEvent.metadata` or
  any log line — only `USER_ACTIVATION_CREATED` (no secret in its
  metadata) and `USER_ACTIVATED` are audited for this flow.
  `redactSensitiveData` (see [Logging and PII](#logging-and-pii))
  provides a second layer of defense against a token accidentally
  reaching a log or audit call site.

## Resident invitations (Phase 4)

### Invitation authorization

A resident may create an invitation only for a unit they hold an
**ACTIVE** `ResidentUnitMembership` for, in an organization where their
`OrganizationMembership` role is `RESIDENT` and **ACTIVE** — both checked
explicitly (`InvitationsService.assertResidentOwnsUnit`), not implied by
one another. The `unitId` a client supplies is never trusted as proof of
anything by itself: ownership is proven by a single query
(`ResidentUnitMembership.findFirst({ userId, unitId, status: 'ACTIVE',
unit: { status: 'ACTIVE' } })`) that embeds the unit's own active status
in the same lookup, per [Database safety](#database-safety-tenant-scoped-queries)
— a not-found result covers "not your unit," "inactive relationship,"
and "unit itself deactivated" identically, and a bare `findUnique` by
unit id is never used as a first step. `SECURITY_GUARD` and
`ORGANIZATION_ADMIN` accounts cannot create invitations through this
path (they have no `ResidentUnitMembership` row by construction, and it
is additionally checked explicitly for defense in depth), and
`PLATFORM_SUPER_ADMIN` gets no automatic bypass, consistent with the
platform-admin rule in [Authorization](#authorization). Admin-created
invitations on a resident's behalf are not implemented — see
[api.md](./api.md) for the current route list.

An invitation is scoped to the resident who created it
(`createdByUserId`) for every read/write: list, detail, and revoke all
filter by it, so one resident can never see or act on another's
invitations. There is no household-shared invitation visibility in
Phase 4.

### Enumeration-safe token resolution

`GET /api/v1/invitations/resolve/:token` is public and unauthenticated —
possession of the opaque token is the only credential — so it is
designed against enumeration from the ground up:

- The response is **always HTTP 200** with a `state` field
  (`VALID | NOT_ACTIVE_YET | EXPIRED | REVOKED | INVALID`), never a 404
  for "not found." Varying HTTP status by outcome is itself an
  enumeration oracle at scale; collapsing to one status code removes
  that signal entirely.
- A token that doesn't exist, is malformed, or belongs to a different
  organization all collapse into the same `INVALID` state and response
  shape — there is no way to distinguish "wrong" from "doesn't exist"
  from the outside.
- `EXPIRED` and `REVOKED`, by contrast, are surfaced honestly with real
  invitation details (organization name, unit label, validity window).
  This is deliberately **not** an enumeration risk: reaching those states
  requires already possessing the specific high-entropy token in
  question (see [Token storage](#token-storage) — 256 bits, CSPRNG), not
  a guess: a random guess can only ever land on `INVALID`. A legitimate
  visitor who received a real, now-expired link deserves an honest "this
  expired" rather than an indistinguishable "invalid."
- Token lookup is a single hash-then-`findUnique` on a unique index
  (`hashToken(rawToken)` against `registrationTokenHash`) — the same
  cheap-to-reject pattern already used for `RefreshToken`/
  `ActivationToken` lookups. SHA-256 is intentionally used instead of a
  slow password-style hash (argon2id): the input already has 256 bits of
  CSPRNG entropy, so there is no offline-guessing attack to slow down,
  only a lookup to make possible — spending argon2id-level CPU on every
  public lookup would itself be a cheap denial-of-service lever against
  the endpoint.
- `GET /api/v1/invitations/resolve/:token` is rate-limited
  (30/5 min per IP — see [Rate limiting](#rate-limiting)) in addition to
  the above, as defense in depth, not as the primary control.
- The response never includes the creating resident's identity, the
  invitation's internal id, or any field beyond organization display
  name, unit display label, organization timezone, invitation type, and
  the validity window — see `TokenResolveResponseDto`
  (`packages/types`). See [api.md](./api.md) for the exact response
  shape.

## Visitor registration (Phase 5)

### Registration re-validation

`POST /api/v1/invitations/:token/register` **never trusts a prior**
`GET /invitations/resolve/:token` **response.** It independently
re-resolves the invitation by token hash and re-checks, in this order:
already-`REGISTERED` (→ 409 `ConflictException`, checked first and
separately so a losing concurrent request gets a deterministic
conflict rather than a generic rejection), `REVOKED`/`revokedAt` set,
`registrationTokenExpiresAt` passed, and `unit.status !== 'ACTIVE'` (all
three → `RegistrationTokenInvalidException`, 400). This collapses
not-found/expired/revoked/not-active-yet into one rejection —
distinguishing further isn't necessary because the public GET already
safely reveals that much, and the POST is a mutation with its own
friction (a full form plus rate limiting), unlike the cheap GET.
Registration is **deliberately allowed before `validFrom`** — a visitor
registering ahead of their scheduled visit is the expected flow; only
`registrationTokenExpiresAt` (mirroring `validUntil`) gates whether it's
too late to register at all. `organizationId` and `unitId` are always
derived from the resolved invitation row, never accepted from the
request body — a visitor cannot influence which tenant or unit their
registration is scoped to.

### Document data security

Phase 5 stores **no raw or encrypted full identity-document number** —
a deliberate decision, not an oversight. The reasoning:

- Nothing in Phase 5 (or the currently planned Phase 6 gate-scan flow)
  needs to read the full number back. Storing a retrievable value — even
  encrypted — would be pure added risk (a bigger blast radius on any
  future database compromise) with no corresponding product benefit.
- What's actually needed is (a) a masked display hint, and (b) a safe
  way to recognize a repeat visitor within the same organization. Both
  are satisfiable without ever persisting the full number:
  - `documentNumberLast4` — plaintext, exactly 4 characters, display-only
    ("Cédula ••••1234").
  - `documentLookupHash` — `hashIdentityLookup` (`@acceso/security`),
    `HMAC-SHA-256(IDENTITY_HASH_SECRET, "${organizationId}:${documentType}:${normalizedNumber}")`.
    A **keyed** hash, deliberately not plain unsalted `SHA-256(documentNumber)`.
    Identity-document numbers are low-entropy compared to a CSPRNG
    session/invitation token — an attacker with a stolen database dump
    could brute-force an unkeyed hash offline against the small space of
    valid document formats in minutes. The HMAC key
    (`IDENTITY_HASH_SECRET`, a distinct application secret from
    `SESSION_SECRET`, required at boot via `packages/config`) makes that
    infeasible without also compromising the secret itself.
  - Folding `organizationId` into the HMAC input (not just relying on
    the `organizationId` column) is defense-in-depth: the same physical
    document in two different organizations can never produce a
    comparable hash, even if one organization's data were ever exposed
    and compared against another's.
- `verificationStatus` is written as `SELF_REPORTED` and **only**
  `SELF_REPORTED` in Phase 5 — a typed document number is never
  represented as verified anywhere in the API or UI. `DOCUMENT_VERIFIED`
  and the other stronger statuses exist in the enum for later phases
  (an actual gate-side document check) but nothing writes them yet.
- The full document number is never logged, never included in
  `AuditEvent.metadata`, and never returned in any API response —
  `RegisterVisitorResponseDto` and `PassResolveResponseDto` contain no
  document field at all.

### Consent

Registration atomically creates one `ConsentRecord`
(`consentType: DATA_PROCESSING`) per successful registration, capturing
`policyVersion` (a versioned identifier for the specific consent text
shown, `VISITOR_PRIVACY_NOTICE_VERSION` in
`packages/validation/src/legal.ts`), `acceptedAt`, and the request's
`ipAddress`/`userAgent`. The request body's `consentAccepted` field is
`z.literal(true)` — omitting it or sending `false` both fail
validation, so consent can never be implied by a missing field or a
client default. Decreto 36-2012 Art. 11 puts the burden of proving
consent on the data controller, which is why each row is versioned.

The registration form shows a summary of the privacy notice before the
checkbox, covering each item Ley 787 Art. 7 requires: who is responsible
(the community, with Acceso as processor), purpose, who sees the data,
which fields are required and the consequence of refusing, retention,
hosting outside Nicaragua, and how to exercise access/correction/deletion
rights (the community's `contactEmail`/`contactPhone`, returned by the
public token-resolve endpoint for this purpose). The full notice is the
public page `/privacidad`; staff and residents accept the terms at
`/terminos` plus that notice at account activation (`acceptTerms:
z.literal(true)` on `POST /auth/activate`, recorded as
`termsVersion` in the `USER_ACTIVATED` audit event's metadata).

**This text has not yet been reviewed by a Nicaraguan lawyer.** It is
drafted against Ley 787 and Decreto 36-2012, but review is still required
before production launch. The operator's legal name, address and contact
in `apps/web/src/legal/operator.ts` are placeholders to fill in. The
notice promises deletion 90 days after a pass expires, but no automatic
purge job exists yet; that job must be built before real visitors
register. Bump both version constants (and the matching `version` in
`apps/web/src/legal/*.ts`) on any wording change, so historical rows stay
an accurate record of what each person saw.

### Registration transaction & concurrency

Visitor/consent/access-pass creation happens inside a single Prisma
`$transaction`, and — this is the load-bearing detail — **the
invitation-claiming write runs first**, before any other write:

```
tx.invitation.updateMany({ where: { id, status: 'PENDING_REGISTRATION' },
                            data: { status: 'REGISTERED', registeredAt } })
  → count === 0 ? throw ConflictException : continue
tx.visitor upsert (find-by-documentLookupHash, or create)
tx.consentRecord.create(...)
tx.accessPass.create(...)
```

This ordering was arrived at after an integration test
(`visitor-registration.e2e-spec.ts`, "two concurrent registrations
against the same invitation produce exactly one AccessPass") caught a
real bug in the first implementation, which performed the claiming
`updateMany` **last**: two truly concurrent transactions could both
reach `accessPass.create()` (whose `invitationId` column is `@unique`)
before either committed, and the loser failed with a raw Postgres
unique-constraint violation — a 500, not the intended clean 409. With
the claim moved first, the `updateMany`'s `WHERE status =
'PENDING_REGISTRATION'` takes a row lock; a second, truly concurrent
transaction's identical `updateMany` blocks until the first commits or
rolls back, then re-evaluates its `WHERE` clause against the
now-`REGISTERED` row and matches zero rows — so **only the winning
transaction ever attempts the subsequent inserts**, and the loser gets
a deterministic `ConflictException` with no unique-constraint race
possible. This is the same "atomic `updateMany` in the `WHERE`"
pattern already established for invitation revocation and refresh-token
rotation, applied to a multi-statement transaction rather than a
single-statement update.

### AccessPass token & QR strategy

**Invitation token ≠ AccessPass token.** `AccessPass.tokenHash` is a
completely separate CSPRNG credential (`generateSecureToken`/
`hashToken`, the same primitive used everywhere else in this system),
generated fresh at registration time and never derived from, or
combinable with, the invitation's `registrationTokenHash`. The
invitation token authorizes _registering_ a visitor; the access-pass
token authorizes _gate scanning and entry/exit confirmation_ as of
Phase 6 — conflating them would mean a link meant only to let someone
register could also be used to claim entry, which is not an acceptable
trust boundary.

Only the hash is ever persisted (`AccessPass.tokenHash`, unique). The
raw token is returned exactly once, embedded in `passUrl`
(`${APP_URL}/p/{rawToken}`) in the registration response body — this is
also, deliberately, the one and only time the raw token is ever
producible, since only its hash exists afterward (see "Pass-view
credential" below for the resulting limitation).

The frontend QR (`apps/web/src/app/p/[token]/page.tsx`, `qrcode.react`)
encodes that same URL — **never a JSON payload, and never any visitor
data.** No name, document number, date of birth, phone, unit, or
resident information is ever embedded in the QR itself; the QR proves
only possession of an opaque, unguessable identifier. Everything a
scanner or viewer sees beyond the code (organization, destination,
visitor name, validity window, status) comes from a live, server-
authoritative lookup (`GET /access-passes/resolve/:token`) at render
time, not from data baked into the code — so a revoked pass's QR
immediately displays as revoked without needing to be regenerated or
reissued.

### Pass-view credential

**Decision: the AccessPass's own token serves both roles** — the
visitor viewing their pass in a browser, and (as of Phase 6) a gate
scanning it for entry — rather than issuing a second, distinct
"pass-view" token. This is deliberate, not an oversight: a physical
access pass already works this way (the one artifact you hold is the
one thing you present), so reusing one credential for both roles
matches the real-world object being modeled, and a second token would
add a parallel lookup/lifecycle to keep in sync with the first for no
corresponding security benefit — anyone able to view the pass already
necessarily possesses the same token a gate scan would need. This is
explicitly **not** the same decision as conflating the invitation token
with the access-pass token (rejected above): those authorize two
different actions (register vs. enter) for two different intended
holders at two different times, where the pass-view and gate-scan roles
are the same holder, the same artifact, at overlapping times.

**Resulting limitation, stated plainly:** because only the token's hash
is ever stored, the raw pass token cannot be re-derived or re-sent after
the registration response. If a visitor loses the `/p/{token}` link they
were redirected to (but still has the original `/i/{token}` invitation
link), `GET /invitations/resolve/:token` will correctly report
`state: 'REGISTERED'` but has no raw pass token to hand back — there is
no recovery path in Phase 5. A resend/notification mechanism (e.g.
re-emailing the pass link) is out of scope until the notification
infrastructure lands in a later phase.

### Registration policy disclosure

`GET /invitations/resolve/:token` includes a `registration` object
(`requireVisitorDocument`, `requireVisitorDateOfBirth`,
`requireVisitorPhone`, `allowVehiclePlate`) when — and only when — the
token resolves to `VALID` or `NOT_ACTIVE_YET`, so the registration form
can render exactly the fields a given organization's policy actually
asks for, no more and no less. This reveals no PII and no internal
state beyond which optional fields exist — the same class of
already-public information as the organization/unit display names
already returned by this endpoint — so it carries no additional
enumeration risk. The resident-provided `visitorName` is also returned
here, explicitly as registration-form context only ("the resident
identified you as…") — it is never presented as, or treated as, a
verified identity; the visitor's own self-reported `fullName` on the
registration form is what becomes authoritative.

## Gate security (Phase 6)

### Guard authorization

A `SECURITY_GUARD` may scan/confirm entry/confirm exit **only** at a
gate they currently hold an ACTIVE `GuardGateAssignment` for, to an
ACTIVE `Gate`, via an ACTIVE `SECURITY_GUARD` `OrganizationMembership`.
Every `/security/gates/:gateId/*` route resolves all of this in a
**single query** (`GuardGateAccessResolver.resolve`,
`apps/api/src/security/guard-gate-access.util.ts`):

```
GuardGateAssignment.findFirst({
  where: { gateId, status: 'ACTIVE', gate: { status: 'ACTIVE' },
           membership: { userId, status: 'ACTIVE', role: 'SECURITY_GUARD' } },
})
```

— the same "embed every check in the query itself" idiom as
[Database safety](#database-safety-tenant-scoped-queries), generalized
to a route with no `:organizationId` param at all: `organizationId` for
everything downstream is _derived from this row_, never accepted from
client input. A gate id from another organization, a gate the guard
isn't assigned to, a deactivated assignment, a deactivated gate, and a
deactivated/wrong-role membership all collapse into the same "not
found" result and the same `ForbiddenGateException` (403,
`FORBIDDEN_GATE`) — there is no legitimate reason for a guard to
distinguish those cases, and collapsing them avoids leaking which
gates/organizations exist. A resident or org admin has no
`GuardGateAssignment` row by construction and is denied identically; a
`PLATFORM_SUPER_ADMIN` gets no automatic bypass, consistent with the
platform-admin rule in [Authorization](#authorization) — nothing in the
security module consults `platformRole` at all.

### Pass validation states

A single shared pure function, `computeAccessDecision`
(`apps/api/src/security/access-decision.util.ts`), is the **only** place
that turns `(AccessPass, Visitor, now)` into a guard-facing decision —
reused identically by scan and by entry-confirmation's pre-check, so
"do not duplicate validation logic between public pass view, guard
scan, entry confirmation" (an explicit Phase 6 requirement) holds by
construction rather than by convention. It wraps Phase 5's
`computeEffectivePassStatus` and adds exactly one more check on top: a
`BLOCKED` `Visitor.status`, checked _before_ pass-time validity, so a
blocked visitor with a technically-still-valid pass is reported as
blocked (the more actionable fact for a guard), not expired.

The result is a two-part shape — `{ decision: 'AUTHORIZED' }` or
`{ decision: 'DENIED', reason }` — deliberately _not_ a flat enum of
`AUTHORIZED | EXPIRED | REVOKED | USED | NOT_ACTIVE_YET | BLOCKED | ...`.
Collapsing every denial into one `DENIED` decision plus a structured
`AccessDecisionReason` avoids a redundant, ever-growing top-level enum
and lets the frontend map exactly one field to precise Spanish copy
("Pase vencido," "Pase revocado," …). `INVALID` (token doesn't resolve
to any pass) and `WRONG_ORGANIZATION` (the pass exists but belongs to a
different organization than the scanning gate) are kept as distinct
top-level decisions, since they mean "no authorization decision could
even be evaluated" — not "evaluated and denied." `WRONG_ORGANIZATION` is
deliberately surfaced to guards (unlike the public pass-resolve
endpoint, which would collapse the same case into `INVALID`) — a guard
is a privileged, authenticated, rate-limited, audited actor, and knowing
"this code belongs to a different community" is operationally useful in
a way that would be an enumeration leak to an anonymous caller.
`WRONG_GATE` (a pass restricted to a specific gate within its own
organization) is explicitly **not** implemented — Phase 6 has no
per-gate pass restriction concept; documented here as a Phase 7+
possibility, not built prematurely.

### Scan does not redeem

`POST /security/gates/:gateId/scan` is **read-only** — it looks up the
`AccessPass` by token hash, computes the decision above, and returns
visitor/pass/destination information. It never touches `useCount` or
`status`. A guard may scan the same code any number of times
(accidentally, while double-checking a document, before the visitor has
actually reached the barrier) with zero effect on the pass — this is
enforced structurally, not just by convention: `SecurityService.scan`
has no write path to `AccessPass` at all. Only the separate, explicit
`POST /security/gates/:gateId/entries` call — gated behind the guard
tapping "CONFIRMAR ENTRADA" — ever redeems a pass. See "Entry
transaction & concurrency" below.

### Identity check

`OrganizationPolicy.requireGateIdentityCheck` (default `true`) governs
whether a guard must complete a physical document comparison before
entry can be confirmed. When required, `POST .../entries` accepts an
`identityCheck` of `MATCHED | MISMATCH | NOT_PRESENTED` — the server
independently re-verifies the policy requirement rather than trusting
the field's presence/absence to mean anything by itself (same
re-validation posture as registration). `MATCHED` is the only value
that lets the atomic redemption proceed; `MISMATCH`/`NOT_PRESENTED`, or
omitting the field entirely when required, immediately records a
`DENIED` `AccessEvent` (`IDENTITY_MISMATCH`/`IDENTITY_NOT_PRESENTED`)
without ever attempting the redemption `UPDATE` — **the server, not the
guard-app UI, enforces that a required check actually happened**; a
compromised or buggy client cannot skip it by simply not rendering the
buttons. `identityCheckResult` on the resulting `AccessEvent` is
distinct from `VisitorIdentity.verificationStatus` — the guard's
physical comparison never upgrades or claims anything about the latter
(it's Phase 5's registration-time field and stays `SELF_REPORTED`
regardless of a `MATCHED` gate check).

**Explicit guard rejection** is independent of the identity check: the
request body's `reject: true` (checked _before_ identity check
evaluation, so it applies even when no check is required at all)
records `GUARD_DENIED` and denies unconditionally — the guard's own "no"
always overrides an otherwise-`AUTHORIZED` pass.

### Entry transaction & concurrency

This is the most safety-critical sequence in the system — see the full
sequence diagram in
[architecture.md](./architecture.md#entryexit-transaction--concurrency-phase-6).
`SecurityService.confirmEntry` never trusts a prior `scan` result: it
re-resolves the guard/gate, re-fetches the pass, and re-runs the full
decision computation from scratch on every call.

The atomic redemption itself is a **narrowly-scoped, parameterized raw
SQL `UPDATE`** — the one deliberate exception to "Prisma's query
builder, not raw SQL" in this codebase, because Prisma cannot express a
conditional `SET status = CASE WHEN ... END` in a single `updateMany`
call, which this needs (mark `USED` only when `maxUses` is reached):

```sql
UPDATE access_passes
SET "useCount" = "useCount" + 1,
    "status" = CASE
      WHEN "maxUses" IS NOT NULL AND "useCount" + 1 >= "maxUses" THEN 'USED'::"AccessPassStatus"
      ELSE "status"
    END,
    "updatedAt" = (now() AT TIME ZONE 'UTC')
WHERE "id" = $1 AND "organizationId" = $2 AND "status" = 'ACTIVE'
  AND "validFrom" <= (now() AT TIME ZONE 'UTC')
  AND "validUntil" >= (now() AT TIME ZONE 'UTC')
  AND ("maxUses" IS NULL OR "useCount" < "maxUses")
RETURNING "id", "status", "useCount", "maxUses"
```

**`(now() AT TIME ZONE 'UTC')`, not bare `now()`, is load-bearing.**
`validFrom`/`validUntil` are stored as UTC-equivalent `timestamp(3)
without time zone` values (see
[database.md "Conventions"](./database.md#conventions)), but a bare
`now()` is evaluated in the Postgres _session's_ configured `TimeZone`
(`America/Managua` locally) — comparing the two directly silently skews
by the zone's UTC offset. This was a real bug caught during Phase 6
development (every entry confirmation spuriously denied as
out-of-window) and is now the standing rule for any future raw SQL
timestamp comparison in this codebase.

The `UPDATE`'s own row lock is what makes two concurrent guards
confirming the same `SINGLE_USE` pass safe — no explicit `SELECT ... FOR
UPDATE` is needed. Two truly concurrent transactions both attempting
this `UPDATE` for the same `id` serialize on Postgres's row lock; the
second one's `WHERE` clause re-evaluates _after_ the first commits, sees
the now-`USED` row, and matches zero rows. **The atomic claim must
happen before creating the `AccessEvent` row** — the same "claim first"
lesson Phase 5's registration transaction learned the hard way (see
[Registration transaction & concurrency](#registration-transaction--concurrency)):
if the `AccessEvent` were created first, both transactions could race to
create it, and the loser would hit a raw constraint violation instead
of a clean, expected denial.

When the `UPDATE` matches zero rows, the pre-check already passed
(otherwise it would have short-circuited earlier), so the failure means
the pass's own state moved between the pre-check and the `UPDATE` —
either lost the race to another confirmation, or the validity window
closed in the interim. The service re-fetches the pass and re-runs
`computeAccessDecision` to report the _real, current_ reason rather
than a stale guess.

### Recurring redemption window

A `RECURRING` pass (Phase 8, see
[database.md "RecurrenceRule"](./database.md#recurrencerule--implemented-phase-8))
needs one more check inside the same atomic `UPDATE` above: not just
"is `now` within `validFrom`/`validUntil`" (the outer date range) but
"is `now` also within _today's_ scheduled day-of-week and time-of-day."
Unlike `validFrom`/`validUntil` (fixed UTC instants), a schedule like
"Mon/Wed/Fri 7am–4pm" is inherently local time — meaningless without
the organization's timezone — which raised a real design choice:

- ❌ **Push day/time extraction into the raw SQL itself**
  (`EXTRACT(DOW FROM now() AT TIME ZONE org.timezone)`) would require
  joining `Organization` into the atomic `UPDATE` — a meaningfully
  bigger, riskier change to the single most safety-critical query in
  this codebase.
- ✅ **Compute today's allowed window as two UTC instants in the
  application, immediately before the transaction**, then pass those
  as ordinary bind parameters into the same `WHERE` clause — chosen
  instead, because it keeps the query's actual time-comparison
  mechanism identical to the existing `validFrom`/`validUntil` checks
  (bind-parameter instants compared server-side, no app-side
  pre-check-then-trust gap). The only new thing is that one bind
  parameter is now itself derived from a recurrence rule instead of
  being a stored column.

`computeTodaysRecurringWindowUtc` (`apps/api/src/common/timezone.util.ts`)
does the computation, reusing the exact same
`Intl.DateTimeFormat`-based offset-derivation technique as
`startOfTodayUtc` (format `now` through the organization's timezone,
measure the drift from a UTC-naive guess, apply it) — extended to also
resolve the local day-of-week and a specific start/end time-of-day. It
returns `null` when today's local day-of-week isn't in the schedule at
all. The extended `WHERE` clause:

```sql
  AND (
    "recurrenceRuleId" IS NULL
    OR now() BETWEEN $3::timestamptz AND $4::timestamptz
  )
```

`$3`/`$4` are the computed `windowStart`/`windowEnd` — real JS `Date`
instances (absolute instants), so they're compared against bare `now()`
(itself `timestamptz`, timezone-independent internally) rather than
against `(now() AT TIME ZONE 'UTC')` — the naive-timestamp comparison
`validFrom`/`validUntil` use. Mixing the two conventions in one clause
would reintroduce exactly the session-timezone skew bug the
`AT TIME ZONE 'UTC'` rule above exists to prevent; explicit
`::timestamptz` casts on both sides of this second comparison keep it
unambiguous regardless of the Postgres session's configured `TimeZone`.
A pass with no `recurrenceRuleId` (every `SINGLE_USE`/`DAY_PASS` pass)
short-circuits the `OR` and is completely unaffected.

The window is **recomputed fresh on every attempt, including a retried
redemption** — never cached or stored — so there is no staleness
window to reason about. This is a UX-correctness property, not a
security one: a few seconds of clock drift at a day/time _boundary_ is
an inconsequential edge case, unlike the double-redemption race the
rest of this query protects against. The identical check (same helper,
same organization timezone) also gates the read-only `scan()` pre-check
and `confirmEntry`'s pre-check, both via `computeAccessDecision`, so a
guard sees `OUTSIDE_RECURRING_SCHEDULE` (distinct from
`OUTSIDE_VALIDITY` — see
[database.md "AccessEvent"](./database.md#accessevent--implemented-phase-6))
consistently across scan and entry, exactly like every other denial
reason in this system.

### Idempotency

Mobile networks are unreliable; a guard may tap "CONFIRMAR ENTRADA"
twice, or a request may time out and retry. The client generates a
fresh UUID (`crypto.randomUUID()`) once per confirm-entry/confirm-exit
_action_ and resends the same key on any retry of that same tap.
`AccessEvent.idempotencyKey` is scoped
`@@unique([accessPassId, eventType, idempotencyKey])`.

Before attempting the redemption `UPDATE` at all,
`SecurityService.confirmEntry` checks for an existing `ENTRY` event with
this exact `(accessPassId, idempotencyKey)` and, if found, returns that
original result immediately — no re-validation against now-possibly-
different state. The subtler case: two requests carrying the **same**
idempotency key racing at the database level (the check-before-insert
window). If the `UPDATE` matches zero rows, the code checks _again_,
this time inside the transaction, for a sibling event with the same key
— Postgres's row lock guarantees that if a concurrent transaction with
the same key already committed, this second check will see it under
READ COMMITTED (the lock forces this transaction's `UPDATE`, and
therefore everything after it, to wait until the winner's commit). This
distinguishes "my own retry, which already succeeded" (returns the
original success) from "a genuinely different, independent confirmation
attempt" (denied as `PASS_USED` if it lost) — different idempotency
keys never see each other's events, by construction of the unique
index.

### Single-use vs. day-pass redemption semantics

See [database.md "Single-use vs. day-pass redemption semantics"](./database.md#accesspass--implemented-phase-5-creation-phase-6-redemptionexit-recurrenceruleid-added-phase-8)
for the schema-level mechanics. In short: `SINGLE_USE` (`maxUses = 1`)
becomes `USED` on its first successful entry; `DAY_PASS` (`maxUses =
null`) never becomes `USED` through ordinary entries and supports
repeated entry/exit cycles within its validity window — a real `null` =
unlimited semantics, not a large fixed number standing in for
"unlimited."

### Exit scanning — removed post-Phase-7

There is no exit confirmation endpoint. `POST /security/gates/:gateId/exits`
and `SecurityService.confirmExit` (and the `EXIT`/exit-specific
`AccessEvent` rows they produced) existed through Phase 6 and were
deleted outright, not left dead, once real staging use showed guards at
a residential gate never check visitors on the way out — see
"Entry-only guard portal" in
[architecture.md](./architecture.md#current-status). A `DAY_PASS`'s
"repeated entry within its validity window" (see [database.md
"Single-use vs. day-pass redemption
semantics"](./database.md#accesspass--implemented-phase-5-creation-phase-6-redemptionexit-recurrenceruleid-added-phase-8))
is enforced purely by `maxUses = null` never becoming `USED` — it no
longer depends on any exit event existing first.

### Denied events

A `DENIED` `AccessEvent` is created only for a scan/confirmation that
identifies a **real, known pass** that is then denied (expired, revoked,
used, not-yet-active, blocked visitor, identity mismatch, explicit guard
rejection). A malformed or never-issued token (`INVALID`) creates **no**
event at all — see [Rate limiting](#rate-limiting) for why the control
against random-token spam is the rate limiter, not a noisy audit trail.
`decisionReason` is always one of the structured
`AccessDecisionReason` enum values — guards select from controlled UI
actions (buttons), never free text.

### Admin access log & current visitors

`GET /organizations/:organizationId/access` (`ORGANIZATION_ADMIN` only,
own organization, `OrganizationRolesGuard` + `@Roles('ORGANIZATION_ADMIN')`)
is a tenant-scoped, paginated, filterable (gate, event type, unit,
visitor-name search, date range) view over `AccessEvent` — never
unlimited history, never a visitor's document number (the DTO has no
document field at all).

`GET /organizations/:organizationId/access/current`
(`AccessService.currentVisitors`) means, despite the path and the
`CurrentVisitorDto`/`visitorsCurrentlyInside` naming, **"who entered
today"** — every `ENTRY`/`MANUAL_ENTRY` `AccessEvent` from the start of
the organization's own calendar day (`startOfTodayUtc(organization.timezone)`,
never the server's or UTC's day boundary), a plain indexed query, no
`DISTINCT ON`. This is a **post-Phase-7 redefinition, not the original
Phase 7 design**: the original query derived "currently inside" by
taking each pass's single most recent `ENTRY`/`EXIT` movement (a
`DISTINCT ON` raw SQL query, since Prisma's query builder has no
equivalent) — that stopped being meaningful once exit scanning was
removed (see "Exit scanning — removed post-Phase-7" above): with no
code path left that could ever create an `EXIT` event, the old query
would keep accumulating every visitor who has ever entered, forever,
rather than reflecting anything current. "Entered today" is the
meaningful equivalent under an entry-only model, and is simpler, not
more complex, than what it replaced.

The guard portal's own "Registro de entradas" view
(`GET /security/gates/:gateId/events`) is a _different_ endpoint — it
reuses `AccessService.list` (the same paginated, filterable log the
admin access page uses), server-forcing `gateId` to the guard's own
assigned gate and `eventType=ENTRY`, reached only through a proven
`GuardGateAssignment` (the same guard-authorization path every other
security endpoint uses). It is not the same code path as
`currentVisitors` above.

### Gate exception: pass lookup (no QR)

Pilot policy, chosen by the product owner: **pass lookup only.** A visitor
who cannot show a usable QR (dead phone, deleted message) can be admitted
only through a pass a resident already issued:

1. The guard picks the destination home and types at least two letters of
   the visitor's name (`POST /security/gates/:gateId/lookup`). Only passes
   of the guard's assigned gate's community, for that home, that would be
   admitted right now are returned (at most 5; never blocked, revoked,
   expired, used up, or out of schedule). Both inputs are required, so the
   endpoint cannot list a community's or a home's visitors; it is rate
   limited (20 / 5 min per guard) and every search is audited
   (`MANUAL_LOOKUP_SEARCHED`: home and result count, not the typed name).
2. Confirming (`POST …/manual-entries`) runs the same revalidation,
   atomic redemption, and idempotency as a QR entry. Because the QR was not
   presented, the **identity check is mandatory regardless of community
   policy**: only `MATCHED` admits; `MISMATCH` / `NOT_PRESENTED` record a
   denial.
3. The event is an ordinary `ENTRY` (so counts, notifications, and history
   work unchanged) with `metadata = { method: 'MANUAL_LOOKUP', reason,
authorizedByUserId }`, where the authorizer is the resident whose
   invitation is the basis. The audit action is
   `MANUAL_LOOKUP_ENTRY_CONFIRMED`. The admin access log labels these
   entries "sin QR (búsqueda manual)".

Never authorization: a name match alone, the guard's assertion, or lost
connectivity. No pass means no entry through the app; the resident must
invite the visitor (or the community's paper procedure applies, see
operations.md "Gate internet outage"). `MANUAL_ENTRY` stays reserved for a
future approved override without a pass, which this policy does not
include. Tests: `apps/api/test/manual-lookup.e2e-spec.ts`,
`tests/e2e/lookup.spec.ts`.

## Time handling

- All timestamps are stored as UTC instants via Prisma `DateTime`, per
  [Conventions](./database.md#conventions) — this has been true since
  Phase 1. The underlying Postgres column type is `timestamp(3) without
time zone`, not `timestamptz`; Prisma's client always reads/writes
  these correctly as UTC regardless, but **raw SQL must explicitly
  normalize `now()`/`CURRENT_TIMESTAMP` to UTC** before comparing —
  see [Entry transaction & concurrency](#entry-transaction--concurrency)
  for the real bug this caused in Phase 6 and the
  `(now() AT TIME ZONE 'UTC')` fix.
- `Organization.timezone` (IANA identifier, `America/Managua` default —
  see [database.md](./database.md)) determines how a resident's
  `validFrom`/`validUntil` input is _interpreted_: the resident enters
  organization-local wall-clock time, not the browser's own local time
  or UTC. The frontend (`apps/web/src/lib/timezone.ts`,
  `zonedTimeToUtcIso`) converts that wall-clock input to the correct UTC
  instant using the organization's timezone before it ever reaches the
  API — the API itself only ever accepts and returns full ISO 8601 UTC
  instants (`z.string().datetime()`, no bare offset-less "local" strings
  accepted). This avoids the classic bug of naively concatenating a date
  and a time string and calling `new Date()` on it, which silently
  assumes the _server's_ or _browser's_ own timezone — wrong whenever a
  resident, the API server, and the organization are in three different
  zones.
- `InvitationsService.computeEffectiveStatus` and
  `computeTokenResolutionState` (`apps/api/src/invitations/invitation-status.util.ts`)
  are pure functions with no I/O, unit-tested directly against fixed
  instants for the exact time-boundary cases that are easy to get wrong:
  not-yet-active, expired, and the exact-boundary instant itself (is
  `now === validUntil` still valid?). See [database.md](./database.md#invitation--implemented-phase-4-registeredat-added-phase-5-recurrenceruleid-added-phase-8)
  for why `EXPIRED`/"not active yet" are computed rather than stored.
- `AccessPass.validFrom`/`validUntil`/`maxUses` (Phase 5) are copied
  directly from the invitation at registration time — the pass's
  validity window is defined to _be_ the invitation's visit window, with
  no independent recomputation or additional timezone conversion at copy
  time (both are already-UTC `DateTime` columns). `computeEffectivePassStatus`/
  `computePassResolutionState` (`apps/api/src/access-passes/access-pass-status.util.ts`)
  mirror `computeEffectiveStatus`'s computed-not-stored approach exactly,
  including dedicated unit tests for every state and exact time boundary.

## Tenant isolation

Tenant isolation is treated as a security boundary, not a convenience
filter:

- Every tenant-owned table has a required `organizationId` foreign key.
- `OrganizationMembership` is the single source of truth for who can act
  within a given organization and with what role — resolved fresh from
  the database on every request, never cached in or trusted from a token.
- Automated tests explicitly attempt cross-tenant reads/writes — resident
  vs. resident, org admin vs. another org, a user with memberships in
  multiple organizations, and a client-supplied `organizationId` that
  refers to a real organization the caller simply isn't a member of — and
  assert denial. See `apps/api/test/tenant-isolation.e2e-spec.ts`, which
  runs against a real Postgres database rather than mocking the
  membership lookup.
- **As of Phase 6**, the same discipline extends to gates: a guard
  presenting a real, valid `AccessPass` token through a _different_
  organization's gate is denied (`WRONG_ORGANIZATION`), and a guard's
  own gate access never spans organizations, since
  `GuardGateAssignment` — the only source of a guard's `gateId`→
  `organizationId` mapping — is itself tenant-scoped. See
  [Guard authorization](#guard-authorization) and the "tenant isolation"
  tests in `security.e2e-spec.ts`.

## QR / access-pass security

**Fully implemented as of Phase 6** — creation and resolution (Phase 5),
plus scanning, entry/exit confirmation, and revocation-visibility at the
gate (Phase 6; see [Gate security](#gate-security-phase-6) above for the
scan/entry/exit mechanics in full):

- A QR code encodes an **opaque, high-entropy token embedded in a URL**
  (`${APP_URL}/p/{token}`) — never plaintext visitor name, document
  number, date of birth, address, phone, or a database primary key, and
  never a raw JSON payload. See
  [AccessPass token & QR strategy](#accesspass-token--qr-strategy) for
  the full design.
- Only a cryptographic hash (SHA-256, via `hashToken`) of the token is
  stored (`AccessPass.tokenHash`, unique); the raw token exists only in
  the QR image and the one-time registration response that created it.
- `GET /api/v1/access-passes/resolve/:token` is public, unauthenticated,
  and follows the exact same enumeration-safe design as invitation
  token resolution (always HTTP 200, a `state` field
  (`VALID | NOT_ACTIVE_YET | EXPIRED | REVOKED | USED | INVALID`), a
  random/unknown token collapsing to `INVALID`), rate-limited at 30/5
  min per IP.
- `POST /api/v1/me/invitations/:invitationId/pass/revoke` is
  owner-only: the resident who created the originating invitation may
  revoke the resulting pass, proven by `findFirst({ id: invitationId,
createdByUserId: userId }, include: { accessPass: true })` — the same
  ownership-in-the-query pattern as
  [Database safety](#database-safety-tenant-scoped-queries). Revocation
  is atomic (`updateMany({ where: { id, status: 'ACTIVE' } })`),
  idempotent on an already-revoked pass, and rejected as a genuine
  conflict on a `USED` pass. A revoked pass resolves as `REVOKED`
  immediately and authoritatively via the public resolve endpoint — no
  caching or propagation delay, since the QR encodes only the token, and
  every resolution is a live server lookup.
- A QR proves **possession of an authorization token**, not identity.
  The system never claims a visitor is "identity verified" just because
  they typed a document number — see
  [Document data security](#document-data-security) and
  `VisitorIdentity.verificationStatus`.
- Scanning (`POST /security/gates/:gateId/scan`) is read-only and never
  redeems; only explicit entry confirmation
  (`POST /security/gates/:gateId/entries`) increments `useCount` and can
  mark the pass `USED` — see [Scan does not redeem](#scan-does-not-redeem).
  Validation is fully server-authoritative on every call: guard/gate
  assignment, tenant match, time window, pass status, use count,
  revocation, and blocklist are all rechecked from scratch, never cached
  client-side as truth or trusted from a prior scan.
- Single-use redemption is protected by an atomic, parameterized raw SQL
  `UPDATE` whose own row lock serializes concurrent confirmation
  attempts — see
  [Entry transaction & concurrency](#entry-transaction--concurrency).

**Not yet implemented (later-phase scope, explicitly out of Phase 6):**
offline/degraded scanning, gate hardware integration, automatic gate
opening, and manual-entry bypass beyond the architected-but-unused
`MANUAL_ENTRY`/`MANUAL_EXIT` event types. Rotating/dynamic QR codes
remain a documented future option (see threat-model.md) and are
intentionally not built for MVP.

## Token storage

| Token                         | Stored as                                                                                                                                                                                                                   |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Invitation registration token | SHA-256 hash only (`Invitation.registrationTokenHash`), returned once at creation, in every environment (see [Resident invitations](#resident-invitations-phase-4))                                                         |
| Access-pass (QR) token        | SHA-256 hash only (`AccessPass.tokenHash`), returned once at registration, embedded in `passUrl` — a completely separate token from the invitation's (see [AccessPass token & QR strategy](#accesspass-token--qr-strategy)) |
| Refresh token                 | SHA-256 hash only (`RefreshToken.tokenHash`), rotated on every use                                                                                                                                                          |
| Activation token              | SHA-256 hash only (`ActivationToken.tokenHash`), single-use, dev-only response exposure                                                                                                                                     |
| Access token                  | HS256 JWT, not persisted server-side — only `Session` metadata is; 15-minute TTL                                                                                                                                            |
| Passwords                     | argon2id (`User.passwordHash`)                                                                                                                                                                                              |

All tokens are generated with a CSPRNG (`crypto.randomBytes`, via
`generateSecureToken` in `@acceso/security`), never `Math.random()` or a
predictable counter.

## Input validation and output handling

- Every API boundary validates input with a shared `zod` schema
  (`packages/validation`) before it reaches domain logic.
- Prisma's parameterized queries prevent SQL injection; raw SQL is avoided,
  and if ever required, must use parameter binding — never string
  concatenation.
- React's default escaping prevents XSS in rendered output; any
  `dangerouslySetInnerHTML` usage requires explicit sanitization and a code
  review note explaining why it's necessary.
- A Content-Security-Policy, `X-Content-Type-Options`, `X-Frame-Options` /
  `frame-ancestors`, `Referrer-Policy`, and HSTS (in production, over TLS)
  are applied via `helmet` at the API layer starting Phase 2.
- Request size limits and JSON body limits are enforced at the API layer.

## Rate limiting

`RateLimitGuard` (`apps/api/src/common/guards/rate-limit.guard.ts`) is a
fixed-window limiter backed by Redis (`RateLimiterService` runs `INCR` and
`EXPIRE` in one Lua script, so a counter can never be left without an
expiry — the earlier two-command version could leave a permanent lockout
if the process died between them, and the script repairs any such key it
finds). A 429 carries `Retry-After`.

Every `@RateLimit` declares its **key strategy** explicitly
(`RateLimitKeyStrategy`), and a route may declare several limits that all
must pass:

- `ip` — trusted client IP only. Used by every public route (refresh,
  activation, token inspection/resolution, visitor registration, reset
  completion). Before this was explicit, the guard fell back to a raw
  body `email` field on public routes — and the guard reads the body
  before validation — so a caller could rotate an arbitrary `email` value
  to mint fresh buckets, including on refresh's coarse ceiling.
- `user` — the authenticated user id (server-derived), so residents or
  guards sharing a NAT never share a bucket.
- `email` — IP plus normalized email (bounded length), for per-account
  limits. Always paired with an `ip` limit on the same route, because the
  email is caller-chosen: login has 10 / 5 min per IP + email **and** 100 /
  5 min per IP; password-reset requests pair theirs with a per-IP limit in
  `PasswordResetService`.

Integration tests clear rate-limit counters before each test
(`test/utils/isolate-rate-limits.ts`, isolated test Redis only), so
per-IP limits shared by the whole test run cannot leak between tests.

Applied today via `@RateLimit()` to
`POST /auth/login` (see above), `POST /auth/refresh` (see
[Refresh rate limiting](#refresh-rate-limiting)),
`POST /auth/activate` (10/5 min), `POST /me/invitations` (20/5 min, per
resident), the public `GET /invitations/resolve/:token` (30/5 min, per
IP — no authenticated user to key by), the public
`POST /invitations/:token/register` (10/5 min, per IP — registration is
unauthenticated by design, so there is no per-caller identity to key by
until after a token is validated), and the public
`GET /access-passes/resolve/:token` (30/5 min, per IP, same rationale as
invitation resolution). **As of Phase 6**, also applied to
`POST /security/gates/:gateId/scan` (120/5 min) and `.../entries` (60/5
min) — both are behind `JwtAuthGuard`
and therefore automatically keyed by the authenticated guard's `userId`,
the same two-tier scheme as every other authenticated route; no special
handling was needed to get per-guard isolation. `POST
/me/invitations/:invitationId/pass/revoke` is likewise keyed by
authenticated `userId` with no separate consideration needed. Password
recovery has its own layered limits (see
[Password recovery](#password-recovery)).

**Client IP.** Every IP-keyed bucket depends on `request.ip` being the
real client. Behind a hosting proxy it is the proxy's address unless
`CLIENT_IP_HEADER` (Railway: `x-real-ip`) or `TRUST_PROXY` is set — without
either, every user would share one bucket per scope. `TRUST_PROXY=true` is
rejected at boot because it trusts the client-supplied leftmost
`X-Forwarded-For` entry. Setup and verification: docs/deployment.md
"Client IP behind a proxy."

### Refresh rate limiting

Every full page load calls `POST /auth/refresh` (the access token lives
only in memory), so the old 30-per-5-minutes-per-IP bucket was shared by
every user behind one NAT, carrier-grade NAT, or — before `CLIENT_IP_HEADER`
— the hosting proxy. It also counted logged-out page loads. The limits are
now (`REFRESH_LIMITS`, `apps/api/src/auth/auth.service.ts`):

| Bucket         | Key                    | Limit       | Counts                                                                                                  |
| -------------- | ---------------------- | ----------- | ------------------------------------------------------------------------------------------------------- |
| Flood ceiling  | IP                     | 600 / 5 min | every request (guard on the route)                                                                      |
| Per session    | server-side session id | 30 / 5 min  | valid refresh tokens                                                                                    |
| Invalid tokens | IP                     | 30 / 5 min  | presented-but-invalid, revoked, expired, or replayed tokens; past the limit they get 429 instead of 401 |

- The per-session key is the session id found by looking the token up —
  never a value the caller chooses, so forged cookies cannot mint fresh
  buckets.
- Valid sessions are never blocked by another client's invalid traffic
  from the same address (only the coarse flood ceiling is shared).
- A request without a refresh cookie does no lookup and counts only
  toward the flood ceiling.
- The per-session check runs before the token is rotated, so a rate-limited
  request does not burn the token: the same cookie works once the window
  resets (`Retry-After`). Reuse detection is unchanged.
- Client side (`apps/web/src/lib/api.ts`): refreshes are deduplicated per
  tab and serialized across tabs with a Web Lock, so two tabs restoring at
  once never send the same token twice (which reuse detection would treat
  as theft and revoke the session). Visitor and legal pages skip the
  session bootstrap entirely (`isSessionlessPath`).

Regression tests: `apps/api/test/rate-limits.e2e-spec.ts` (36 refreshes
from one IP across 12 sessions, forged-token floods, spoofed
`X-Forwarded-For`, per-session limit and recovery, window expiry, key
repair, both proxy modes).

### Password recovery

`POST /auth/password-reset/request` → emailed link →
`/reset-password?token=…` → `POST /auth/password-reset/inspect` and
`POST /auth/password-reset/complete` (`PasswordResetService`).

- **Non-enumerating.** The request endpoint returns `204` with no body for
  any well-formed email. Lookup, token creation, and sending run after
  the response, so timing does not depend on whether the account exists.
  Unknown, disabled, and not-yet-activated accounts get nothing (the last
  finish setup through their activation link). Unknown addresses are not
  written to the audit log.
- **Tokens.** 32 random bytes, only the SHA-256 hash stored
  (`PasswordResetToken`), 30-minute expiry, one outstanding link per
  account (a new request revokes older ones). Completing claims the row
  atomically (`usedAt: null` → now), so a link works once even under
  concurrent submissions.
- **Link.** Built only from the validated `APP_URL` (https in deployed
  environments); nothing from the request is used. `/reset-password` is
  served with `Referrer-Policy: no-referrer` and `noindex`.
- **Sessions.** Completing a reset revokes every session and refresh
  token of the user (all devices); existing access tokens stop working
  immediately because `JwtAuthGuard` re-checks the session. The user then
  signs in with the new password; memberships and role routing are
  unchanged.
- **Limits.** 5 / 15 min per IP + email (guard); 20 / hour per IP across
  all emails (429, independent of account existence); at most 3 emails per
  account per hour (excess requests are silently dropped, so an inbox
  cannot be flooded and the response never changes). Completion: 10 / 5
  min per IP.
- **Logging.** Raw tokens and passwords are never logged; delivery
  failures log only the error code. Audit: `PASSWORD_RESET_REQUESTED` and
  `PASSWORD_RESET_COMPLETED` (with the number of revoked sessions).
- **Delivery** uses the existing email provider (`password_reset`
  template). In development the dev provider captures it without sending,
  so local testing needs a token issued directly in the database (see
  `tests/e2e/password-reset.spec.ts`).

Tests: `apps/api/test/password-reset.e2e-spec.ts`,
`tests/e2e/password-reset.spec.ts`.

Because the public token/pass-resolve endpoints are IP-keyed rather than
user-keyed, their integration tests explicitly reset the Redis rate-limit
buckets between test cases (`resetRateLimits`,
`apps/api/test/utils/reset-rate-limits.ts`) — unlike the authenticated
suites, where every test's freshly-created user naturally gets its own
bucket, many `it()` blocks in the same public-endpoint test file would
otherwise share one IP-keyed bucket and spuriously exhaust it. A
dedicated test in `access-passes.e2e-spec.ts` exercises the
authenticated pass-revoke route from the _same_ IP across multiple
distinct invitations for the same resident, and separately confirms an
unrelated resident/guard/platform-super-admin get their own outcomes —
preserving the Phase 4 fix (bare-IP keying would let every resident
behind the same NAT share one bucket) into the Phase 5 surface. **Phase
6 adds the equivalent explicit test for guards**
(`security.e2e-spec.ts`, "does not let two different guards on the same
network share one authenticated bucket"): one guard exhausts their own
`entries` rate-limit bucket entirely, and a second, independent guard —
issuing requests from the same test-runner IP — is confirmed unaffected,
because both are keyed by `userId`, not by IP alone. This matters more
here than almost anywhere else in the system: many guards on the same
gate's local network (or the same guardhouse Wi-Fi) is the _normal_
operating condition, not an edge case.

## CORS (Phase 7)

`apps/api/src/main.ts` calls `app.enableCors({ origin: allowedOrigins,
credentials: true })`, where `allowedOrigins` is `APP_URL` plus whatever
`ADDITIONAL_CORS_ORIGINS` (a comma-separated env var, optional) supplies.
**Never a wildcard** — a credentialed CORS response (this API always sets
`credentials: true` so the browser sends the refresh cookie) combined with
`origin: '*'` would let any website read authenticated responses on a
victim's behalf, which is why the library-level wildcard shortcut is never
used here regardless of how many origins end up allowed. The common
single-frontend topology needs no `ADDITIONAL_CORS_ORIGINS` at all —
`APP_URL` alone is the allowlist. See docs/deployment.md "Staging
deployment preparation" for when a second origin (e.g. a staging preview
domain sharing one API) is legitimate.

## Security headers (Phase 7)

The API applies `helmet()` (`crossOriginResourcePolicy: 'cross-origin'`,
since the web app is a different origin/port and would otherwise be
blocked by the default `same-origin` CORP independently of the CORS
headers above) — this API only ever returns JSON, so helmet's default CSP
(`default-src 'self'`) is harmless and has no bearing on camera access,
which is governed entirely by the _web app's_ own headers.

The web app (`apps/web/next.config.ts`) sets its own CSP, explicitly
allowing what the QR scanner and API calls need:
`connect-src 'self' <api-origin>` (fetch/XHR to the API),
`worker-src 'self' blob:` (the `qr-scanner` library's Web Worker, served
as a same-origin static asset — see docs/architecture.md "Camera QR
scanner"), and a `Permissions-Policy` of `camera=(self)` — explicitly
**granting** same-origin camera access (the scanner's entire reason for
existing) while denying it to any embedded cross-origin frame. `script-src`
and `style-src` include `'unsafe-inline'`: Next.js App Router injects
inline hydration data and Tailwind runtime styles without a nonce wired
through middleware, and this app has no such middleware yet. A
nonce-based CSP would be strictly tighter and is a reasonable future
hardening candidate — noted here as a known, accepted gap, not silently
missing.

## Cookies (Phase 7 review; SameSite revisited after the first real staging deploy)

The refresh-token cookie (`apps/api/src/auth/auth.controller.ts`) is set
`HttpOnly` (never readable by JavaScript, defeating XSS-based theft),
`Secure` whenever `NODE_ENV=production` (insecure — i.e. sent over plain
HTTP — in local development only, where there is no HTTPS to require),
and scoped to the narrow `REFRESH_COOKIE_PATH`, not site-wide.

`SameSite` is environment-conditional (`refreshCookieSameSite()`):
`Strict` locally, `None` whenever `NODE_ENV=production`. This changed
from a Phase 7 assumption that turned out to be wrong in practice: the
original design assumed the web app and API would always be same-site,
and treated a genuinely-different-site topology as hypothetical/unplanned.
The first real staging deploy (Railway) immediately proved that
assumption false — Railway assigns each service its own
`*.up.railway.app` subdomain, and that suffix is registrable-domain-
isolated (deliberately, so one customer's subdomain can't read another's
cookies), making the web app and API genuinely cross-site from a
browser's perspective despite both being "ours." `SameSite=Strict` (and
even `Lax`) silently refused to let the browser store the cookie at all
under that topology — confirmed by logging in against the live staging
URL and finding zero cookies were set, despite the login response itself
succeeding. `SameSite=None` requires `Secure`, which is already gated on
the identical `NODE_ENV=production` condition, so `None` never applies
without it. This is a real reduction in the cookie attribute's own CSRF
contribution — `OriginCheckGuard` (see "CSRF" above) is now the sole
practical CSRF defense in a cross-site deployment, not defense in depth
on top of `SameSite`. That guard was already designed and tested as a
complete, independent control, so this doesn't leave a gap — it removes
a redundant second layer that turned out to be geometrically impossible
to keep in this topology, not a load-bearing one.

**Update, same day:** the cross-site topology this section describes
turned out to have a second, more severe consequence than a weakened
`SameSite` — Safari blocks third-party cookies outright, regardless of
`SameSite=None`, so real login still didn't persist there even after the
fix above (confirmed with WebKit specifically: zero cookies stored,
immediately after login, not just after a reload). Fixed at the
deployment-topology level instead of the cookie level: `apps/web`'s
`next.config.ts` now proxies `/api/v1/*` to the API over Railway's
private network (`API_INTERNAL_URL`, see `docs/staging-setup.md` "Why
the browser never talks to the API's public domain directly"), so the
browser only ever observes one origin. The recommended staging setup is
therefore **not actually cross-site** in practice — `SameSite=None` in
the code above is a safety net for a topology that isn't the recommended
one, not the thing that made login work.

## Environment validation (Phase 7 hardening)

Beyond Phase 2's "required variable, fails fast if missing" baseline
(next section), `packages/config/src/env.ts` now runs a second validation
pass — `checkProductionSafety`, applied only when `NODE_ENV` is
`production` or `staging` — that additionally rejects:

- A `SESSION_SECRET` or `IDENTITY_HASH_SECRET` that looks like a
  placeholder (`changeme`, `secret`, `password`, `test`, `example`, a
  string of one repeated character, or anything with fewer than 8 distinct
  characters) rather than real `openssl rand -base64 32` output.
- An `APP_URL` or `API_URL` that doesn't start with `https://` — see
  docs/deployment.md "HTTPS requirement" for why this specifically matters
  (camera access, secure cookies, PWA installability all depend on it).

Local development (`NODE_ENV=development`, the default) is completely
unaffected by either check — a developer's `.env` can use short secrets
and `http://localhost` exactly as before. See
`packages/config/src/__tests__/env.test.ts` for the exact boundary cases
this enforces.

## Structured logging (Phase 7)

The API replaces Nest's default console logger with `JsonLogger`
(`apps/api/src/common/logging/json-logger.ts`) — one JSON object per log
line (`timestamp`, `level`, `message`, optional `context`/`trace`),
filtered by the configured `LOG_LEVEL`, with every message passed through
the same `redactSensitiveData` defensive pass `AuditService` already
uses. `RequestLoggingMiddleware`
(`apps/api/src/common/logging/request-logging.middleware.ts`) additionally
emits one line per completed request — `requestId`, `method`, `route`
(the route _pattern_, e.g. `/organizations/:organizationId/units`, never
the resolved URL with real ids inline), `status`, `durationMs`, and, for
authenticated requests, `userId`/`organizationId` (read from
`request.authContext`/`request.membership`, both already populated by
`JwtAuthGuard`/`OrganizationRolesGuard` by the time the response
finishes). This line **never** includes headers, query strings, or
request/response bodies — there is no second place for a token or
document number to leak into logs beyond what the rest of this document
already governs.

## Secrets management

- No credential is ever committed to git. `.env.example` documents variable
  names and shapes only, never real values.
- Local development uses `.env` (git-ignored). Staging/production use the
  deployment platform's secret manager.
- The application fails fast at boot if a required environment variable is
  missing or malformed — enforced by `packages/config`'s zod-validated
  environment schema. `SESSION_SECRET` (the access-token JWT signing key,
  minimum 32 characters) is required as of Phase 2. `IDENTITY_HASH_SECRET`
  (the HMAC key for document lookup hashing, minimum 32 characters, and
  deliberately **distinct** from `SESSION_SECRET` — a compromise of one
  should not automatically compromise the other) is required as of
  Phase 5 — see [Document data security](#document-data-security).
- **As of Phase 7**, production/staging additionally reject
  placeholder-shaped secrets and non-HTTPS URLs — see "Environment
  validation" above.

## CSRF

Login is authenticated purely by request body (email/password); there is
no ambient credential for a cross-site request to ride along on, so it
needs no CSRF-specific defense. `POST /auth/refresh`, by contrast,
authenticates via the ambient `HttpOnly` refresh cookie — the classic CSRF
shape — so it additionally requires `@RequireTrustedOrigin()`
(`OriginCheckGuard`), which rejects the request unless its `Origin`
(falling back to `Referer`) matches the configured `APP_URL`. This is
defense in depth on top of the cookie's `SameSite=Strict` attribute, which
already blocks it from being attached to most cross-site requests.
`POST /auth/logout` authenticates via the `Authorization` header instead
of a cookie, so it isn't CSRF-exposed the same way and doesn't need the
Origin check.

## File uploads

Identity-document images (when an organization's policy requires them) are
never stored in PostgreSQL. They go to a private, non-public S3-compatible
bucket via a signed upload URL; access for review is via a short-lived
signed read URL, never a public link. Retention is governed by
`DataRetentionRecord` and is intentionally shorter than general access-log
retention.

## Logging and PII

- Every request gets a `requestId` (`RequestIdMiddleware` — reuses an
  inbound `X-Request-Id` header if present, otherwise generates one),
  echoed in the response header and in the standardized error envelope, so
  a client-reported error can be correlated to server-side logs. See
  "Structured logging (Phase 7)" above for how that correlation actually
  reaches a log line.
- `redactSensitiveData` (`@acceso/security`) recursively strips any object
  key matching password/token/secret/authorization/cookie-like patterns
  before it reaches `AuditEvent.metadata` or an error-filter log line —
  applied defensively at that boundary so a call site forgetting to omit a
  sensitive field can't leak it into durable storage or logs.
- Audit logs (`AuditEvent`) are the durable, queryable record of
  security-relevant actions and are append-only at both the application
  and database-role level (no application role has an UPDATE/DELETE path
  exposed; a DB-level grant restriction is Phase 9). Actions recorded as
  of Phase 2: `LOGIN_SUCCESS`, `LOGIN_FAILURE`, `LOGOUT`,
  `LOGOUT_ALL_SESSIONS`, `REFRESH_TOKEN_REUSE_DETECTED`,
  `AUTHORIZATION_DENIED_TENANT`, `AUTHORIZATION_DENIED_ROLE`, and
  `PLATFORM_ADMIN_SENSITIVE_ACCESS`. Added in Phase 3: `UNIT_CREATED`,
  `UNIT_UPDATED`, `GATE_CREATED`, `GATE_UPDATED`,
  `RESIDENT_MEMBERSHIP_CREATED`, `RESIDENT_MEMBERSHIP_UPDATED`,
  `RESIDENT_ASSIGNED_TO_UNIT`, `RESIDENT_REMOVED_FROM_UNIT`,
  `GUARD_MEMBERSHIP_CREATED`, `GUARD_MEMBERSHIP_UPDATED`,
  `GUARD_ASSIGNED_TO_GATE`, `GUARD_REMOVED_FROM_GATE`,
  `USER_ACTIVATION_CREATED`, `USER_ACTIVATED`. Added in Phase 4:
  `INVITATION_CREATED`, `INVITATION_REVOKED` — metadata includes
  `invitationId`, `unitId`, `type`, and the validity window, never the
  raw registration token, the full share URL, or the visitor's phone
  number. Added in Phase 5: `VISITOR_REGISTERED`, `ACCESS_PASS_CREATED`,
  `CONSENT_ACCEPTED` (all recorded with `actorType: 'SYSTEM'` after the
  registration transaction commits — the actor is the anonymous visitor,
  not an authenticated `User`) and `ACCESS_PASS_REVOKED` (`actorType:
'USER'`, the revoking resident). Metadata may contain `visitorId`,
  `invitationId`, `accessPassId`, `unitId`, pass type, and the validity
  window — **never** the raw invitation token, the raw access-pass
  token, the full `passUrl`/QR content, the full document number, date
  of birth, or the phone number. Added in Phase 6: `ENTRY_CONFIRMED` and
  `ENTRY_DENIED` (`actorType: 'USER'`, the confirming/denying guard —
  recorded whether the outcome was `AUTHORIZED` or `DENIED`, including
  identity-check failures and explicit guard rejections). `EXIT_CONFIRMED`
  existed alongside these through Phase 6 but is no longer emitted by
  anything — exit scanning was removed post-Phase-7 (see "Exit scanning —
  removed post-Phase-7" above); old `EXIT_CONFIRMED` rows from before the
  removal may still exist in a long-lived database's audit history.
  Metadata may contain `accessPassId`, `visitorId`,
  `gateId`, `unitId`, and (for denials) the structured
  `AccessDecisionReason` — **never** the raw pass token, the guard's
  identity-check narrative beyond the enum value, or the visitor's
  document number. Added in Phase 7: `ORGANIZATION_SETTINGS_UPDATED` and
  `ORGANIZATION_POLICY_UPDATED` (`actorType: 'USER'`, the admin who made
  the change) — metadata is a changed-field diff (`{fieldName: {before,
after}}`, only fields that actually changed), which is safe to store
  directly since every General/Policy field is non-sensitive display or
  configuration metadata, never a secret. Exposed read-only to the
  organization's own admins via `GET /organizations/:organizationId/audit`
  → `/admin/audit` (tenant-scoped by construction — see
  `AuditService.list`'s doc comment — and never exposes platform-wide
  events, i.e. rows with `organizationId: null`). `scan` (read-only, never mutates anything) is
  deliberately not audited, same rationale as token/pass _resolution_
  (both public GET endpoints), which is also not audited: a
  potentially-repeatedly-hit endpoint where the rate limiter is the
  actual control, and logging every hit would be noisy without being
  actionable. All metadata passes through `redactSensitiveData` before
  it's persisted, and provisioning/activation audit metadata specifically
  never includes a password, the raw
  activation token, or more identity detail than is already visible to
  the actor's own role (see
  [Admin-controlled provisioning](#admin-controlled-provisioning-and-account-activation)).
- A failed audit write is logged and swallowed rather than failing the
  request it's observing — losing an audit row is bad, a 500 on a
  successful login because the audit write hiccuped is worse.

## Notification reliability (Phase 7; email channel removed post-Phase-7)

`NotificationsService.queueAndDispatch` (`apps/api/src/notifications/`)
is called strictly **after** the triggering business transaction has
already committed — the same placement as every `AuditService.record`
call it sits next to in `VisitorRegistrationService.register`,
`SecurityService.confirmEntry`, and
`AccessPassesService.revokeForInvitation`. The entire method body is one
try/catch that logs and swallows any failure rather than ever rethrowing,
so a database hiccup while writing the outbox row can never turn an
already-successful ENTRY/registration response into a 500. Concretely:
`ENTRY` transaction commits → (separate step) `Notification` row created
→ (separate step) delivery attempted. `IN_APP` — the only channel this
dispatches today — "delivery" is just the row becoming visible via
`GET /me/notifications`; there is no external step, so there is nothing
left here that can fail the way a real delivery provider could.

`EMAIL` was removed as a notification channel entirely (both the
`emailEnabled` preference field and the `EMAIL` value of
`NotificationChannel`); email is used only for account activation and
password recovery.

`WHATSAPP` (arrival notices only, opt-in with consent bound to the exact
number) is implemented against Meta's official Cloud API and **disabled
until configured** — see [whatsapp-setup.md](./whatsapp-setup.md) for the
full state table. Its delivery is never awaited by the triggering request:
the guard's entry response returns as soon as the entry commits, and
nothing that happens to the message (including failure to queue it) can
fail or roll back the entry. Before every attempt the recipient's account,
membership, preferences, and consent are re-checked; a delivery that no
longer qualifies is `CANCELLED`, never retried. Each attempt is claimed
atomically (one worker per attempt, across instances), but delivery is
**not exactly-once**: Meta's endpoint has no idempotency key, so an
ambiguous outcome (timeout after sending, lost result) is recorded as
`UNKNOWN` and never resent. `ACCEPTED` means Meta accepted the message, not
that it reached the phone; status webhooks are not implemented. The phone
number is read from the preference at send time and never copied into
notification rows or logs.

Entry notifications are queued only by the request that actually recorded
the entry, so concurrent retries of one confirmation produce one
notification (`security.e2e-spec.ts`, "SAME key").

### Real email delivery — activation only (post-Phase-7)

Email survives for exactly one thing: account activation. It never goes
through `NotificationsService`/the outbox above at all —
`ProvisioningService.sendActivationEmail`, called after every
resident/guard/platform-org provisioning and every resend-activation,
injects `EMAIL_NOTIFICATION_PROVIDER` directly. This is deliberate, not
an oversight: an activation email isn't an opt-in notification a
recipient preference could ever gate — a brand-new user has no
preference row yet, and getting the link isn't optional, it's the only
way they can ever set a password. Failure is caught and logged, never
thrown, matching `toActivationInfoDto`'s existing rationale for never
withholding the raw link — see "Admin-controlled provisioning and
account activation" above.

`EMAIL_NOTIFICATION_PROVIDER` is bound by a factory in
`notifications.module.ts`: `ResendEmailNotificationProvider` when
`env.EMAIL_PROVIDER === 'resend'` and both `RESEND_API_KEY`/`EMAIL_FROM`
are set, `DevEmailNotificationProvider` otherwise — local dev and CI
never need a real key, and swapping providers stays the one-line change
the module's own doc comment always intended. `ResendEmailNotification
Provider.send()` calls Resend's HTTP API directly (no SDK dependency)
and **must throw on any non-2xx response**, since callers (`Provisioning
Service`) rely on the throw to know delivery failed and mark the
activation's `deliveryStatus` accordingly — a provider that swallowed
its own errors would make every send look like a silent success.

## Policy change safety (Phase 7)

`OrganizationSettingsService.updatePolicy` upserts `OrganizationPolicy`
directly — no versioning, no retroactive reapplication. Every consumer of
policy (`InvitationsService`, `VisitorRegistrationService`,
`SecurityService`) reads it once, at the moment of the action being
validated (creating an invitation, registering a visitor, checking
whether identity verification is required at the gate) — never re-reads
it against an already-existing `Invitation`/`AccessPass` row. Concretely:
disabling `allowDayPass` after a `DAY_PASS` invitation has already been
issued does not invalidate that invitation or its resulting `AccessPass`
— it only prevents a _new_ `DAY_PASS` invitation from being created going
forward. Verified by a dedicated integration test
(`organization-settings.e2e-spec.ts`, "does not retroactively invalidate
an already-issued DAY_PASS"). The same reasoning applies symmetrically to
every other policy field — `requireGateIdentityCheck`,
`maxInvitationDurationHours`, and so on all govern future actions only.

## Scanner hardening (Phase 7 review)

`CameraQrScanner` (`apps/web/src/components/CameraQrScanner.tsx`) was
reviewed against the full Phase 7 hardening checklist:

- **`getUserMedia` lifecycle**: acquired in a `useEffect`, released
  (`scanner.stop()` + `scanner.destroy()`) in that effect's cleanup —
  fires on unmount (navigating away from `/security`) and before every
  re-run of the effect (retry).
- **Rear camera preference**: `preferredCamera: 'environment'`.
- **Camera stopped after successful decode**: the decode callback calls
  `scanner.stop()` synchronously, before invoking the parent's `onDecode`
  — a code that remains in frame cannot fire the callback twice while the
  parent is still processing the first result (debounce by construction,
  not a timer).
- **Permission-denied / no-camera states**: distinct `denied` and
  `unavailable` UI states, both reachable and both tested manually.
- **Retry**: the `denied` state's retry button increments an `attempt`
  counter that's in the setup effect's dependency array, forcing a clean
  re-acquisition attempt.
- **HTTPS requirement**: documented in docs/deployment.md — `getUserMedia`
  is a secure-context-only API; this is a browser platform requirement,
  not something application code can work around.

**A real bug found and fixed during this review**: the effect's
dependency array previously included `onDecode` itself — a fresh inline
closure passed from `security/page.tsx` on every parent render — which
meant the camera would stop and restart (a visible flicker, and a real
risk of missing a scan during the restart window) on _any_ unrelated
parent re-render while actively scanning, not just on an intentional
retry. Fixed via an `onDecodeRef` that the decode callback reads through,
removing `onDecode` from the dependency array entirely — see the
component's own doc comments for the exact mechanism.

**Real-device status**: **NOT VERIFIED ON PHYSICAL DEVICE.** Verified via
desktop Chromium (camera present) and Playwright with manual token entry
(camera hardware is not emulated in CI or locally). iPhone Safari and
Android Chrome camera behavior — including any platform-specific
`getUserMedia` quirks — has not been tested on real hardware. This is a
pilot blocker; see docs/pilot-checklist.md "Device testing." Do not treat
this component as field-verified until that testing happens.

## First-run role routing (Phase 7)

A user with more than one active `OrganizationMembership` that resolves
to more than one distinct (role, organization) combination — e.g.
`ORGANIZATION_ADMIN` in one condominium and `RESIDENT` in another, or
`ORGANIZATION_ADMIN` in two different condominiums — is never silently
routed to whichever membership was encountered first (a real risk in the
original Phase 2–6 login code, which used `admin > resident > guard`
priority order and `Array.find()`'s first-match semantics for which
_organization_ to treat as "the" admin org). `AuthProvider`
(`apps/web/src/lib/auth-context.tsx`) computes the full distinct set via
`distinctContexts()`; when it contains more than one entry, both the
login page and every portal layout's route guard redirect to
`/select-role` — an explicit chooser listing every (role, organization
name) combination — instead of guessing. The choice is remembered
(`sessionStorage`, validated against the user's _current_ memberships on
every load so a stale selection from a previous login is never trusted)
so the user isn't asked again until they log out. The common
single-membership case is entirely unaffected — it never touches
`sessionStorage` or shows the chooser, since there is nothing ambiguous to
resolve.

## Error experience (Phase 7)

The API's error envelope (`{error: {code, message, requestId}}`, see
docs/api.md) already never leaks a stack trace, a Prisma error, a database
name, or a Redis detail to the client — `AllExceptionsFilter` guarantees
that for anything that isn't an explicitly-thrown, deliberately-worded
`AppException`. What Phase 7 adds is on the **frontend**: the raw
`error.message` string the API returns is written in English, for
logs/developers, not for a Spanish-speaking resident or guard.
`getErrorMessage()` (`apps/web/src/lib/error-messages.ts`) maps every
`ErrorCode` the API can return to a natural Spanish (or English, depending
on locale) sentence via `dictionary.errors` — e.g. `FORBIDDEN_GATE` →
"No tenés permiso para usar esta entrada.",
`INVITATION_REGISTRATION_INVALID` → "Este pase ya no es válido.",
`AUTH_RATE_LIMITED` → "Demasiados intentos. Esperá unos minutos e intentá
de nuevo." Applied at every user-facing `catch` block that previously
displayed the raw backend message directly (11 call sites across the
resident, admin, security, and public-invitation/pass screens). An
unrecognized code or a network-level failure (no `ApiError` at all) falls
back to a generic "no pudimos completar la acción" message — never a raw
`fetch` rejection or `undefined`.

## Incident response basics (Phase 7)

Basic pilot-scale procedures — not a formal incident-response program,
which is out of scope for this codebase to define. See
docs/pilot-checklist.md for the operational checklist these support.

- **Lost/stolen guard device**: the guard's own password should be
  changed immediately (any admin can prompt this via re-provisioning), and
  their sessions revoked via "logout all devices" (existing Phase 2
  capability, reachable today only via the API — a dedicated admin UI
  button is a reasonable near-term addition). A lost device does not by
  itself expose any visitor's AccessPass token — the scanner never
  displays or stores raw pass tokens, only server-validated decisions.
- **Compromised resident account**: change the password, revoke sessions
  (same mechanism as above), and review that resident's recent
  `AccessEvent`/`AuditEvent` history via `/admin/access` and `/admin/audit`
  for any invitations/passes created that shouldn't have been. Revoke any
  still-`ACTIVE` `AccessPass` the resident issued that looks suspicious.
- **Suspected leaked QR (photographed/forwarded pass)**: revoke the
  specific `AccessPass` immediately (resident self-service, or have an
  admin do it) — revocation is checked on every scan/confirm from that
  moment forward. This is exactly the QR-screenshot threat
  docs/threat-model.md already designs for; revocation is the intended
  mitigation, not a special-case response.
- **Database outage**: the API's `/health/ready` reports not-ready; guard
  scanning, resident invitation creation, and everything else that touches
  Postgres stops working. There is no offline/degraded mode (explicitly
  out of scope for this phase and the product generally so far — see
  MASTER_SPEC.md "Offline / degraded mode"). Guards fall back to a fully
  manual, paper-based process until service is restored — this must be
  communicated to pilot guard staff in advance, not discovered live.
- **Redis outage**: rate limiting fails closed or open depending on the
  specific failure mode of the Redis client library in use; sessions
  backed by JWT access tokens keep working until they expire, but refresh
  and new logins may degrade. Treat as a P1 requiring prompt restoration,
  same urgency as a database outage for practical purposes during a pilot.
- **Internet outage at the gate**: the guard portal requires connectivity
  (no offline mode — see above). Same manual-fallback guidance as a
  database outage applies from the guard's perspective, even though the
  root cause differs.
- **Incorrect entry (guard error, wrong visitor admitted)**: there is no
  "undo" for an `AccessEvent` — it is intentionally append-only (see
  docs/database.md "AccessEvent"). Record what happened as a new manual
  note to the admin/resident directly (outside the system, for now); a
  structured "correction event" mechanism is a reasonable future addition
  if this proves to be a frequent need, not something to retrofit
  speculatively now.
- **Visitor dispute** (e.g. visitor claims they were wrongly denied): the
  full decision trail is already in `AccessEvent.decisionReason` and the
  correlated `AuditEvent` — sufficient to reconstruct exactly what the
  server decided and why, without needing to trust anyone's memory of the
  interaction.

## Privacy and retention

- **Current state (Phase 7): no `DataRetentionRecord` model or scheduled
  purge/anonymization job exists.** Visitor identity and `AccessEvent`
  history are retained indefinitely today. This is an explicit,
  documented gap, not an oversight — see MASTER_SPEC.md's "Privacy"
  section, which describes organization-configurable retention windows
  and scheduled cleanup jobs as intended future architecture. Building
  that prematurely, before a pilot organization has actually decided what
  retention period it needs (a legal/business decision, not primarily a
  technical one), would risk deleting data a real deployment turns out to
  need.
- **What a pilot organization must decide before go-live**: how long
  visitor access records should be retained, and whether/when to
  anonymize or delete visitor identity data. Document this decision
  explicitly (see docs/pilot-checklist.md "Data / privacy") rather than
  leaving an unstated default.
- The application does not render legal conclusions to users; local
  (Nicaragua) legal review of data collection, retention, and deletion
  practices is required before production launch (see
  [product.md](./product.md) and the README's legal/privacy section).

## Dependency and container security

- Dependency scanning (`pnpm audit` / equivalent) and secret scanning run
  in CI on every pull request.
- Docker images run as a non-root user, are built multi-stage to minimize
  runtime surface, and are scanned for known vulnerabilities where the CI
  environment supports it.

### Audit exceptions

Advisories listed in `package.json` → `pnpm.auditConfig.ignoreGhsas` are
skipped by `pnpm audit`. Each one needs a reason and a removal condition here;
review the list whenever dependencies change.

| Advisory                                                                               | Package             | Why it is ignored                                                                                                                                                                                                                                                                                                      | Remove when                                                                                  |
| -------------------------------------------------------------------------------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| [GHSA-fc5q-39xc-vjpf](https://github.com/advisories/GHSA-fc5q-39xc-vjpf) (high, ReDoS) | picomatch `<=4.0.7` | No patched version exists (4.0.7 is the latest release). Pulled in only by lint, test and build tooling (typescript-eslint, eslint-config-next, Vitest/Vite, Tailwind, Nest CLI), which match glob patterns written in this repository, never user input; not part of the running API or web server. Added 2026-11-17. | picomatch publishes a fixed release: drop the ignore, update the lockfile, re-run the audit. |

## OWASP ASVS alignment

The controls above map to ASVS baseline areas: V2 (authentication), V4
(access control), V5 (validation/encoding), V7 (error handling/logging),
V8 (data protection), V9 (communications/TLS), V11 (business logic —
pass-state and concurrency handling), V12 (file/resource handling), and V13
(API security). This is used as a working checklist during Phase 9
hardening, not a compliance certification.
