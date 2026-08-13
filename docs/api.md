# API Conventions

> **Phase 5 status:** `/api/v1/auth/*` (including `activate`), a minimal
> `/api/v1/organizations/:organizationId/members` resource, and
> `/api/v1/organizations/:organizationId/units`, `/residents`, `/gates`,
> `/guards` (with nested assignment routes) and `/api/v1/me/units` /
> `/api/v1/me/gates` (Phase 3) are implemented. As of Phase 4,
> `/api/v1/me/invitations` (list/create/detail/revoke) and the public
> `/api/v1/invitations/resolve/:token` are also implemented. As of
> Phase 5, `POST /api/v1/invitations/:token/register` (public),
> `GET /api/v1/access-passes/resolve/:token` (public), and
> `POST /api/v1/me/invitations/:invitationId/pass/revoke` (owner-only)
> are also implemented. `GET /health` and `GET /health/ready` stay
> unprefixed (Phase 1). Every other resource group below is the agreed
> convention for the phase that implements it.

## Versioning

All application endpoints are namespaced under `/api/v1`. Breaking changes
ship as `/api/v2` rather than mutating v1 behavior in place.

## Resource groups

```text
/auth          implemented
/organizations implemented (members, units, residents, gates, guards)
/me            implemented (units, gates — self-service only)
/units         implemented
/residents     implemented
/visitors      no standalone resource — visitors are created only via /invitations/:token/register (Phase 5)
/invitations   implemented (/me/invitations + public /invitations/resolve/:token + public /invitations/:token/register)
/access-passes implemented (public /access-passes/resolve/:token; revoke lives under /me/invitations/:invitationId/pass/revoke)
/access-events Phase 6
/gates         implemented
/guards        implemented
/devices       Phase 6
/vehicles      Phase 8
/policies      Phase 5+ (read via resolved invitation/registration responses; no standalone admin-facing policy CRUD endpoint yet)
/audit         not exposed via API yet — recorded, queried only via DB
/notifications Phase 7
```

## Contracts, not Prisma models

Controllers never return a Prisma model directly. Every response is a DTO
defined in `packages/types`/`packages/validation`, so internal schema
changes don't silently become public API changes, and so sensitive columns
(password hashes, token hashes) can never leak by omission.

## Pagination

Page-based pagination for list endpoints (`units`, `residents`, `gates`,
`guards`, and — as of Phase 4 — `me/invitations`), chosen over
cursor-based so the admin/resident UI can show conventional "page X of Y"
navigation with page-number controls:

```json
{
  "data": [ ... ],
  "pagination": { "page": 1, "limit": 25, "total": 47, "totalPages": 3 }
}
```

Query params: `page` (default 1), `limit` (default 25, capped at 100
regardless of what's requested), `search` (matched only within the
caller's own organization — never a cross-tenant search), `status`
(`ACTIVE` | `INACTIVE`, where applicable). There is no unlimited/unpaginated
variant of any list endpoint. The type is `PaginatedDto<T>` in
`packages/types`.

## Filtering and sorting

Filterable/sortable fields are explicitly allow-listed per endpoint (never
arbitrary field passthrough) to avoid accidentally exposing internal column
names or enabling expensive unindexed queries. Convention: `?status=ACTIVE`
for filters, `?sort=-createdAt` for sorting (`-` prefix = descending).
`status` filtering and `search` are implemented on the
units/residents/gates/guards list endpoints (Phase 3); `GET
/me/invitations` also supports `status` (Phase 4), but its value set is
the richer _effective_ status
(`PENDING_REGISTRATION | NOT_ACTIVE_YET | EXPIRED | REVOKED | REGISTERED`
— see [database.md](./database.md#invitation--implemented-phase-4)) since
`EXPIRED`/`NOT_ACTIVE_YET` aren't stored columns; it has no `search`
(nothing free-text-searchable on an invitation belongs to a visitor who
never sees this endpoint). Explicit `sort` query-param support is not
implemented on any endpoint yet — each uses a fixed server-side order
(units/gates by name; residents/guards by `createdAt` ascending;
invitations by `createdAt` descending, newest first) — and remains this
doc's convention for when an endpoint needs client-chosen sorting.

## Error format

```json
{
  "error": {
    "code": "ACCESS_PASS_EXPIRED",
    "message": "This access pass has expired.",
    "requestId": "..."
  }
}
```

- `code` is a stable, machine-readable string used for client branching
  logic (e.g. choosing which denial UI to show a guard).
- `message` is safe to display, never a raw exception message.
- Stack traces and internal error detail are never sent to clients; they
  are logged server-side with the same `requestId` for correlation.

## Validation errors

Validation failures use the same envelope with `code: "VALIDATION_ERROR"`
and a `metadata.fields` map of field -> issue, so forms can highlight the
exact input that failed.

## Authentication

Bearer access token (short-lived, 15 minutes) in the `Authorization`
header for API calls after login; the refresh token lives only in an
`HttpOnly` cookie (`refreshToken`, path `/api/v1/auth`) and is never
readable by JavaScript. Every route requires a valid session by default —
`JwtAuthGuard` is registered globally — unless explicitly marked
`@Public()`. Visitor-facing endpoints are token-in-URL-path
authenticated (the opaque invitation/pass token itself) and require no
account: `GET /invitations/resolve/:token` (Phase 4),
`POST /invitations/:token/register`, and
`GET /access-passes/resolve/:token` (both Phase 5) are all `@Public()`.
Guard scanning/redemption endpoints remain Phase 6 scope.

### Implemented endpoints (Phase 2 + Phase 3 + Phase 4 + Phase 5)

| Method   | Path                                                                          | Auth                                            | Notes                                                                                                                                                                           |
| -------- | ----------------------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST`   | `/api/v1/auth/login`                                                          | Public, rate-limited                            | Body: `{ email, password }`. Sets refresh cookie.                                                                                                                               |
| `POST`   | `/api/v1/auth/refresh`                                                        | Public, rate-limited, requires trusted `Origin` | Reads refresh cookie, rotates it.                                                                                                                                               |
| `POST`   | `/api/v1/auth/activate`                                                       | Public, rate-limited                            | Body: `{ token, password }`. One-time; `204` on success.                                                                                                                        |
| `POST`   | `/api/v1/auth/logout`                                                         | Bearer access token                             | Revokes the current session.                                                                                                                                                    |
| `POST`   | `/api/v1/auth/logout-all`                                                     | Bearer access token                             | Revokes every session for the user.                                                                                                                                             |
| `GET`    | `/api/v1/auth/me`                                                             | Bearer access token                             | Current user + active memberships.                                                                                                                                              |
| `GET`    | `/api/v1/organizations/:organizationId/members`                               | Bearer, `ORGANIZATION_ADMIN` in that org        | Lists members.                                                                                                                                                                  |
| `GET`    | `/api/v1/organizations/:organizationId/members/:membershipId`                 | Bearer, admin or self                           | Single member.                                                                                                                                                                  |
| `GET`    | `/api/v1/organizations/:organizationId/units`                                 | Bearer, `ORGANIZATION_ADMIN`                    | Paginated; `search`, `status`.                                                                                                                                                  |
| `POST`   | `/api/v1/organizations/:organizationId/units`                                 | Bearer, `ORGANIZATION_ADMIN`                    | Audits `UNIT_CREATED`.                                                                                                                                                          |
| `GET`    | `/api/v1/organizations/:organizationId/units/:unitId`                         | Bearer, `ORGANIZATION_ADMIN`                    | Includes active residents.                                                                                                                                                      |
| `PATCH`  | `/api/v1/organizations/:organizationId/units/:unitId`                         | Bearer, `ORGANIZATION_ADMIN`                    | Audits `UNIT_UPDATED`.                                                                                                                                                          |
| `POST`   | `/api/v1/organizations/:organizationId/units/:unitId/residents`               | Bearer, `ORGANIZATION_ADMIN`                    | Assigns a resident to a unit. Audits `RESIDENT_ASSIGNED_TO_UNIT`.                                                                                                               |
| `DELETE` | `/api/v1/organizations/:organizationId/units/:unitId/residents/:membershipId` | Bearer, `ORGANIZATION_ADMIN`                    | Soft-removes (status `INACTIVE`). Audits `RESIDENT_REMOVED_FROM_UNIT`.                                                                                                          |
| `GET`    | `/api/v1/organizations/:organizationId/residents`                             | Bearer, `ORGANIZATION_ADMIN`                    | Paginated; `search`, `status`.                                                                                                                                                  |
| `POST`   | `/api/v1/organizations/:organizationId/residents`                             | Bearer, `ORGANIZATION_ADMIN`                    | Provisions a resident (+ optional unit assignment). Audits `RESIDENT_MEMBERSHIP_CREATED` (+ `USER_ACTIVATION_CREATED` if a new account).                                        |
| `GET`    | `/api/v1/organizations/:organizationId/residents/:membershipId`               | Bearer, `ORGANIZATION_ADMIN`                    | Single resident membership + assigned units.                                                                                                                                    |
| `PATCH`  | `/api/v1/organizations/:organizationId/residents/:membershipId`               | Bearer, `ORGANIZATION_ADMIN`                    | Status only. Audits `RESIDENT_MEMBERSHIP_UPDATED`.                                                                                                                              |
| `GET`    | `/api/v1/organizations/:organizationId/gates`                                 | Bearer, `ORGANIZATION_ADMIN`                    | Paginated; `search`, `status`.                                                                                                                                                  |
| `POST`   | `/api/v1/organizations/:organizationId/gates`                                 | Bearer, `ORGANIZATION_ADMIN`                    | Audits `GATE_CREATED`.                                                                                                                                                          |
| `GET`    | `/api/v1/organizations/:organizationId/gates/:gateId`                         | Bearer, `ORGANIZATION_ADMIN`                    | Includes active guards.                                                                                                                                                         |
| `PATCH`  | `/api/v1/organizations/:organizationId/gates/:gateId`                         | Bearer, `ORGANIZATION_ADMIN`                    | Audits `GATE_UPDATED`.                                                                                                                                                          |
| `POST`   | `/api/v1/organizations/:organizationId/gates/:gateId/guards`                  | Bearer, `ORGANIZATION_ADMIN`                    | Assigns a guard to a gate. Audits `GUARD_ASSIGNED_TO_GATE`.                                                                                                                     |
| `DELETE` | `/api/v1/organizations/:organizationId/gates/:gateId/guards/:membershipId`    | Bearer, `ORGANIZATION_ADMIN`                    | Soft-removes. Audits `GUARD_REMOVED_FROM_GATE`.                                                                                                                                 |
| `GET`    | `/api/v1/organizations/:organizationId/guards`                                | Bearer, `ORGANIZATION_ADMIN`                    | Paginated; `search`, `status`.                                                                                                                                                  |
| `POST`   | `/api/v1/organizations/:organizationId/guards`                                | Bearer, `ORGANIZATION_ADMIN`                    | Provisions a guard (+ optional gate assignment). Audits `GUARD_MEMBERSHIP_CREATED` (+ `USER_ACTIVATION_CREATED` if a new account).                                              |
| `GET`    | `/api/v1/organizations/:organizationId/guards/:membershipId`                  | Bearer, `ORGANIZATION_ADMIN`                    | Single guard membership + assigned gates.                                                                                                                                       |
| `PATCH`  | `/api/v1/organizations/:organizationId/guards/:membershipId`                  | Bearer, `ORGANIZATION_ADMIN`                    | Status only. Audits `GUARD_MEMBERSHIP_UPDATED`.                                                                                                                                 |
| `GET`    | `/api/v1/me/units`                                                            | Bearer, any role                                | Caller's own active unit memberships only.                                                                                                                                      |
| `GET`    | `/api/v1/me/gates`                                                            | Bearer, any role                                | Caller's own active gate assignments only.                                                                                                                                      |
| `GET`    | `/api/v1/me/invitations`                                                      | Bearer, any role                                | Caller's own invitations only. Paginated; `status` (effective status set).                                                                                                      |
| `POST`   | `/api/v1/me/invitations`                                                      | Bearer, rate-limited (20/5 min per user)        | Requires ACTIVE `ResidentUnitMembership` for the unit. Policy-enforced. Audits `INVITATION_CREATED`.                                                                            |
| `GET`    | `/api/v1/me/invitations/:invitationId`                                        | Bearer, owner only                              | 404 if not the caller's own invitation.                                                                                                                                         |
| `POST`   | `/api/v1/me/invitations/:invitationId/revoke`                                 | Bearer, owner only                              | Idempotent if already revoked; 409 if already REGISTERED. Audits `INVITATION_REVOKED`.                                                                                          |
| `GET`    | `/api/v1/invitations/resolve/:token`                                          | Public, rate-limited (30/5 min per IP)          | Always `200`; see the `state` field. No account, no internal ids.                                                                                                               |
| `POST`   | `/api/v1/invitations/:token/register`                                         | Public, rate-limited (10/5 min per IP)          | Registers a visitor + creates the AccessPass. Body policy-validated per org. 409 if already REGISTERED. Audits `VISITOR_REGISTERED`, `ACCESS_PASS_CREATED`, `CONSENT_ACCEPTED`. |
| `GET`    | `/api/v1/access-passes/resolve/:token`                                        | Public, rate-limited (30/5 min per IP)          | Always `200`; see the `state` field. Same enumeration-safe shape as invitation resolve, plus `visitorName`.                                                                     |
| `POST`   | `/api/v1/me/invitations/:invitationId/pass/revoke`                            | Bearer, owner only                              | Idempotent if already revoked; 409 if pass is USED; 404 if no pass yet or not the caller's invitation. Audits `ACCESS_PASS_REVOKED`.                                            |

Provisioning responses (`POST .../residents`, `POST .../guards`) include
an `activation` object with `activationUrl` **only** when
`NODE_ENV !== 'production'` — see
[security.md](./security.md#admin-controlled-provisioning-and-account-activation).

`POST /me/invitations` responses include a `shareUrl` (the full
registration link, raw token embedded) **in every environment** — unlike
the activation URL above, the caller (the resident) is the invitation's
legitimate first recipient, not a third party. It is present only in the
create response; `GET /me/invitations` and `GET
/me/invitations/:invitationId` never include it, since only the token's
hash is persisted and it can't be re-derived. See
[security.md](./security.md#resident-invitations-phase-4).

### Invitation token resolution response

`GET /invitations/resolve/:token` always returns `200` with:

```json
{
  "state": "VALID",
  "organizationName": "Residencial Demo Managua",
  "organizationTimezone": "America/Managua",
  "unitLabel": "Casa 34",
  "type": "DAY_PASS",
  "validFrom": "2026-08-20T14:00:00.000Z",
  "validUntil": "2026-08-20T20:00:00.000Z",
  "visitorName": "Visitante Demo",
  "vehiclePlate": null,
  "registration": {
    "requireVisitorDocument": true,
    "requireVisitorDateOfBirth": false,
    "requireVisitorPhone": false,
    "allowVehiclePlate": true
  }
}
```

`state` is one of `VALID`, `NOT_ACTIVE_YET`, `EXPIRED`, `REVOKED`,
`REGISTERED` (Phase 5), `INVALID`. Every field except `state` is omitted
when `state` is `INVALID` — a token that doesn't exist, is malformed, or
belongs to a different organization is indistinguishable from the
outside; see
[security.md](./security.md#enumeration-safe-token-resolution) for why.
`visitorName` and `vehiclePlate` echo the resident-provided values from
the invitation (context for the registration form, never a verified
identity); `registration` is present only when `state` is `VALID` or
`NOT_ACTIVE_YET` — see
[security.md "Registration policy disclosure"](./security.md#registration-policy-disclosure).
When `state` is `REGISTERED`, no raw AccessPass token is or can be
included — see
[security.md "Pass-view credential"](./security.md#pass-view-credential).

### Visitor registration

`POST /invitations/:token/register` — body fields depend on the
resolved invitation's `registration` policy flags (all optional unless
required by policy):

```json
{
  "fullName": "Ana Visitante",
  "documentType": "CEDULA",
  "documentNumber": "001-010190-0001A",
  "dateOfBirth": "1990-01-01",
  "phone": "+505 8888 0000",
  "vehiclePlate": "M123456",
  "consentAccepted": true
}
```

`consentAccepted` must be the literal boolean `true` — omitting it or
sending `false` both fail validation (`VALIDATION_ERROR`), so consent
can never be implied by a missing field. Response, on success (`201`):

```json
{
  "visitorName": "Ana Visitante",
  "organizationName": "Residencial Demo Managua",
  "organizationTimezone": "America/Managua",
  "unitLabel": "Casa 34",
  "type": "DAY_PASS",
  "status": "ACTIVE",
  "validFrom": "2026-08-20T14:00:00.000Z",
  "validUntil": "2026-08-20T20:00:00.000Z",
  "passUrl": "https://app.example.com/p/{opaqueAccessPassToken}"
}
```

`passUrl` is the **only** place the raw AccessPass token is ever
returned — see
[security.md "AccessPass token & QR strategy"](./security.md#accesspass-token--qr-strategy).
`status` is the pass's effective status at creation time
(`ACTIVE` or `NOT_ACTIVE_YET`, depending on whether `validFrom` has
already arrived).

### Access-pass resolution response

`GET /access-passes/resolve/:token` always returns `200`, the same
enumeration-safe shape as invitation resolution:

```json
{
  "state": "VALID",
  "organizationName": "Residencial Demo Managua",
  "organizationTimezone": "America/Managua",
  "unitLabel": "Casa 34",
  "visitorName": "Ana Visitante",
  "type": "DAY_PASS",
  "validFrom": "2026-08-20T14:00:00.000Z",
  "validUntil": "2026-08-20T20:00:00.000Z"
}
```

`state` is one of `VALID`, `NOT_ACTIVE_YET`, `EXPIRED`, `REVOKED`,
`USED`, `INVALID`. This is the only public endpoint that returns
`visitorName` alongside pass details — it's what the visitor's own QR
page (`/p/[token]`) renders; no document, date-of-birth, or phone data
is ever included.

### Auth-specific error codes

`AUTH_INVALID_CREDENTIALS`, `AUTH_ACCOUNT_DISABLED`, `AUTH_UNAUTHENTICATED`,
`AUTH_SESSION_REVOKED`, `AUTH_REFRESH_TOKEN_INVALID`,
`AUTH_REFRESH_TOKEN_REUSE_DETECTED`, `AUTH_RATE_LIMITED`,
`AUTH_ORIGIN_MISMATCH`, `AUTH_ACTIVATION_TOKEN_INVALID`, `FORBIDDEN_ROLE`,
`FORBIDDEN_TENANT`, `CONFLICT`, `INVITATION_POLICY_VIOLATION`,
`INVITATION_REGISTRATION_INVALID`, `VISITOR_REGISTRATION_POLICY_VIOLATION`
— all defined in `packages/types` (`ErrorCode`) and thrown via typed
`AppException` subclasses in
`apps/api/src/common/exceptions/app-exception.ts`, so a client can branch
on `error.code` without parsing `error.message`. `CONFLICT` (HTTP 409) is
used for a duplicate unit/gate code within an organization, for
re-provisioning a user who already has an active membership in that
organization, for revoking an invitation that has already reached
`REGISTERED`, for registering an already-`REGISTERED` invitation a
second time (including the losing side of a concurrent double
registration — see
[security.md "Registration transaction & concurrency"](./security.md#registration-transaction--concurrency)),
and for revoking an already-`USED` access pass. `INVITATION_POLICY_VIOLATION`
(HTTP 400) is used when a creation request violates the organization's
`OrganizationPolicy` limits (duration, how-far-in-advance,
day-pass/vehicle-plate allowance, or max-active-invitations-per-resident)
— see
[database.md](./database.md#organizationpolicy--implemented-phase-4-invitation-fields--phase-5-visitor-fields).
`INVITATION_REGISTRATION_INVALID` (HTTP 400) collapses
not-found/expired/revoked/not-active-yet into one rejection for
`POST /invitations/:token/register` — see
[security.md "Registration re-validation"](./security.md#registration-re-validation).
`VISITOR_REGISTRATION_POLICY_VIOLATION` (HTTP 400) is used when the
registration body is missing a field the organization's policy requires
(document, date of birth, phone) or includes a vehicle plate the policy
doesn't collect.

## OpenAPI

Not implemented yet. When added, it should generate from the same DTOs
already used for validation/responses rather than ad hoc route comments,
so the spec can't drift from the real implementation.
