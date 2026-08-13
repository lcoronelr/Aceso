# Security

Acceso controls access to physical residential environments and processes
personal data. Security is core functionality, not an add-on. This document
explains the mechanisms; see [threat-model.md](./threat-model.md) for
threat-by-threat analysis.

> **Phase 4 status:** authentication, `OrganizationMembership`-based
> authorization, tenant isolation, admin-controlled user provisioning/
> activation, and the units/residents/gates/guards authorization model
> (Phase 3), plus — as of Phase 4 — resident-created invitation tokens,
> enumeration-safe public token resolution, server-enforced invitation
> policy, and organization-timezone-aware time handling, are implemented
> and covered by automated tests (`apps/api/test/auth.e2e-spec.ts`,
> `apps/api/test/tenant-isolation.e2e-spec.ts`,
> `apps/api/test/units.e2e-spec.ts`, `apps/api/test/gates.e2e-spec.ts`,
> `apps/api/test/residents.e2e-spec.ts`, `apps/api/test/guards.e2e-spec.ts`,
> `apps/api/test/phase3-authorization.e2e-spec.ts`,
> `apps/api/test/invitations.e2e-spec.ts`). QR/access-pass security
> (visitor-facing), file uploads, retention jobs, and the observability
> items not yet built are still target design for their respective later
> phases, called out inline below.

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
- Login and refresh are rate-limited (Redis `INCR`/`EXPIRE`, keyed by IP +
  normalized email) — see [Rate limiting](#rate-limiting). Password reset
  is not implemented yet (no email delivery exists before Phase 7); when
  it lands it must follow the same "don't reveal whether the email exists"
  rule already applied to login.
- `POST /api/v1/auth/logout` revokes the current session; because
  `JwtAuthGuard` re-checks the `Session` row (not just the JWT's
  signature/expiry) on every request, revocation is immediate — an
  already-issued, still-unexpired access token stops working the instant
  its session is revoked. `POST /api/v1/auth/logout-all` revokes every
  session for the user.
- There is no public self-registration endpoint. Only
  `login`/`logout`/`logout-all`/`refresh`/`me`/`activate` exist under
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
(`ProvisioningService.provisionMembership`):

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
- **The raw activation token/URL is never exposed outside of local
  development.** The admin-provisioning API response includes it only
  when `NODE_ENV !== 'production'`; in production the response confirms
  the membership/user was created but omits the token entirely, since no
  email-delivery provider exists yet (Phase 7 scope). The raw token is
  never written to `AuditEvent.metadata` or any log line — only
  `USER_ACTIVATION_CREATED` (no secret in its metadata) and
  `USER_ACTIVATED` are audited for this flow. `redactSensitiveData` (see
  [Logging and PII](#logging-and-pii)) provides a second layer of defense
  against a token accidentally reaching a log or audit call site.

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

## Time handling

- All timestamps are stored in UTC (Postgres `timestamptz` via Prisma
  `DateTime`), per [Conventions](./database.md#conventions) — this has
  been true since Phase 1 and did not change in Phase 4.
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
  `now === validUntil` still valid?). See [database.md](./database.md#invitation--implemented-phase-4)
  for why `EXPIRED`/"not active yet" are computed rather than stored.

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

## QR / access-pass security

- A QR code encodes an **opaque, high-entropy token** — never plaintext
  visitor name, document number, date of birth, address, phone, or a
  database primary key.
- Only a cryptographic hash (SHA-256) of the token is stored; the raw token
  exists only in the QR image and the one-time response to the client that
  created it.
- Validation is server-authoritative: tenant match, time window, pass
  status, use count, revocation, and blocklist are all rechecked on every
  scan, not cached client-side as truth.
- Single-use redemption is protected by a row-level lock inside a database
  transaction (see the sequence diagram in
  [architecture.md](./architecture.md#entry-transaction-concurrency-phase-6-preview))
  so two concurrent scans of the same single-use pass cannot both succeed.
- A QR proves **possession of an authorization token**, not identity.
  Organization policy can additionally require the guard to visually check
  a presented physical document; the system never claims a visitor is
  "identity verified" just because they typed a document number.
- Short validity windows, revocation, and full scan-attempt logging bound
  the impact of a photographed/leaked QR. Rotating/dynamic QR codes are
  documented as a future option (see threat-model.md) and are intentionally
  not built for MVP.

## Token storage

| Token                         | Stored as                                                                                                                                                           |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Invitation registration token | SHA-256 hash only (`Invitation.registrationTokenHash`), returned once at creation, in every environment (see [Resident invitations](#resident-invitations-phase-4)) |
| Access-pass (QR) token        | SHA-256 hash only (Phase 5)                                                                                                                                         |
| Refresh token                 | SHA-256 hash only (`RefreshToken.tokenHash`), rotated on every use                                                                                                  |
| Activation token              | SHA-256 hash only (`ActivationToken.tokenHash`), single-use, dev-only response exposure                                                                             |
| Access token                  | HS256 JWT, not persisted server-side — only `Session` metadata is; 15-minute TTL                                                                                    |
| Passwords                     | argon2id (`User.passwordHash`)                                                                                                                                      |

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
fixed-window limiter backed by Redis `INCR`/`EXPIRE`, keyed by client IP
plus a secondary key: the **authenticated user's id** when the route is
behind `JwtAuthGuard` (which runs first as a global guard, so
`request.authContext` is already populated), else the normalized `email`
request-body field for the public auth routes that have no authenticated
user yet. This two-tier key means brute force against one account spread
across many IPs, and a spray across many accounts from one IP, are both
bounded independently — and, since Phase 4, that an authenticated
per-actor limit (like invitation creation) actually bounds one resident's
behavior rather than an IP's, which matters because bare-IP keying would
let every resident behind the same NAT/office/apartment-building network
share one bucket. (This IP-only gap is exactly what Phase 4 fixed — an
integration-test run surfaced it as cross-test rate-limit contamination,
tracked down to the guard falling back to a shared `-` key for any route
with no `email` field in its body.) Applied today via `@RateLimit()` to
`POST /auth/login` (10/5 min), `POST /auth/refresh` (30/5 min),
`POST /auth/activate` (10/5 min), `POST /me/invitations` (20/5 min, per
resident), and the public `GET /invitations/resolve/:token` (30/5 min,
per IP — no authenticated user to key by). Password reset, OTP/MFA
verification, QR validation, and manual-lookup search will get the same
treatment as each ships in its respective phase.

## Secrets management

- No credential is ever committed to git. `.env.example` documents variable
  names and shapes only, never real values.
- Local development uses `.env` (git-ignored). Staging/production use the
  deployment platform's secret manager.
- The application fails fast at boot if a required environment variable is
  missing or malformed — enforced by `packages/config`'s zod-validated
  environment schema. `SESSION_SECRET` (the access-token JWT signing key,
  minimum 32 characters) is required as of Phase 2.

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
  a client-reported error can be correlated to server-side logs.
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
  number. Token _resolution_ (`GET /invitations/resolve/:token`) is
  deliberately not audited — it's a public, potentially
  repeatedly-hit-by-the-same-visitor endpoint, and logging every hit
  would be noisy without being especially actionable; the rate limiter
  is the control for that endpoint, not the audit trail. All metadata
  passes through `redactSensitiveData` before it's persisted, and
  provisioning/activation audit metadata specifically never includes a
  password, the raw
  activation token, or more identity detail than is already visible to
  the actor's own role (see
  [Admin-controlled provisioning](#admin-controlled-provisioning-and-account-activation)).
- A failed audit write is logged and swallowed rather than failing the
  request it's observing — losing an audit row is bad, a 500 on a
  successful login because the audit write hiccuped is worse.

## Privacy and retention

- Each organization configures retention windows (e.g. access records vs.
  ID images vs. expired tokens) via `DataRetentionRecord`.
- Scheduled jobs (BullMQ) purge/anonymize data past its retention window,
  while preserving what security/audit requirements still need.
- The application does not render legal conclusions to users; local legal
  review is required before production launch (see
  [product.md](./product.md) and the README's legal/privacy section).

## Dependency and container security

- Dependency scanning (`pnpm audit` / equivalent) and secret scanning run
  in CI on every pull request.
- Docker images run as a non-root user, are built multi-stage to minimize
  runtime surface, and are scanned for known vulnerabilities where the CI
  environment supports it.

## OWASP ASVS alignment

The controls above map to ASVS baseline areas: V2 (authentication), V4
(access control), V5 (validation/encoding), V7 (error handling/logging),
V8 (data protection), V9 (communications/TLS), V11 (business logic —
pass-state and concurrency handling), V12 (file/resource handling), and V13
(API security). This is used as a working checklist during Phase 9
hardening, not a compliance certification.
