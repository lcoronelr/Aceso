# API Conventions

> **Phase 3 status:** `/api/v1/auth/*` (including `activate`), a minimal
> `/api/v1/organizations/:organizationId/members` resource, and — as of
> Phase 3 — `/api/v1/organizations/:organizationId/units`,
> `/residents`, `/gates`, `/guards` (with nested assignment routes) and
> `/api/v1/me/units` / `/api/v1/me/gates` are implemented. `GET /health`
> and `GET /health/ready` stay unprefixed (Phase 1). Every other resource
> group below is the agreed convention for the phase that implements it.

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
/visitors      Phase 5
/invitations   Phase 4
/access-passes Phase 5
/access-events Phase 6
/gates         implemented
/guards        implemented
/devices       Phase 6
/vehicles      Phase 8
/policies      Phase 5+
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
`guards` as of Phase 3), chosen over cursor-based so the admin UI can show
conventional "page X of Y" navigation with page-number controls:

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
As of Phase 3, `status` filtering and `search` are implemented on the
units/residents/gates/guards list endpoints; explicit `sort` query-param
support is not implemented yet — each endpoint uses a fixed server-side
order (units/gates by name; residents/guards by `createdAt`) — and remains
this doc's convention for when an endpoint needs client-chosen sorting.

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
`@Public()`. Visitor-facing endpoints (invitation lookup, registration,
pass display) will be token-in-URL-path authenticated (the opaque
invitation/pass token itself) and require no account; they land in
Phase 4/5.

### Implemented endpoints (Phase 2 + Phase 3)

| Method   | Path                                                                          | Auth                                            | Notes                                                                                                                                    |
| -------- | ----------------------------------------------------------------------------- | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `POST`   | `/api/v1/auth/login`                                                          | Public, rate-limited                            | Body: `{ email, password }`. Sets refresh cookie.                                                                                        |
| `POST`   | `/api/v1/auth/refresh`                                                        | Public, rate-limited, requires trusted `Origin` | Reads refresh cookie, rotates it.                                                                                                        |
| `POST`   | `/api/v1/auth/activate`                                                       | Public, rate-limited                            | Body: `{ token, password }`. One-time; `204` on success.                                                                                 |
| `POST`   | `/api/v1/auth/logout`                                                         | Bearer access token                             | Revokes the current session.                                                                                                             |
| `POST`   | `/api/v1/auth/logout-all`                                                     | Bearer access token                             | Revokes every session for the user.                                                                                                      |
| `GET`    | `/api/v1/auth/me`                                                             | Bearer access token                             | Current user + active memberships.                                                                                                       |
| `GET`    | `/api/v1/organizations/:organizationId/members`                               | Bearer, `ORGANIZATION_ADMIN` in that org        | Lists members.                                                                                                                           |
| `GET`    | `/api/v1/organizations/:organizationId/members/:membershipId`                 | Bearer, admin or self                           | Single member.                                                                                                                           |
| `GET`    | `/api/v1/organizations/:organizationId/units`                                 | Bearer, `ORGANIZATION_ADMIN`                    | Paginated; `search`, `status`.                                                                                                           |
| `POST`   | `/api/v1/organizations/:organizationId/units`                                 | Bearer, `ORGANIZATION_ADMIN`                    | Audits `UNIT_CREATED`.                                                                                                                   |
| `GET`    | `/api/v1/organizations/:organizationId/units/:unitId`                         | Bearer, `ORGANIZATION_ADMIN`                    | Includes active residents.                                                                                                               |
| `PATCH`  | `/api/v1/organizations/:organizationId/units/:unitId`                         | Bearer, `ORGANIZATION_ADMIN`                    | Audits `UNIT_UPDATED`.                                                                                                                   |
| `POST`   | `/api/v1/organizations/:organizationId/units/:unitId/residents`               | Bearer, `ORGANIZATION_ADMIN`                    | Assigns a resident to a unit. Audits `RESIDENT_ASSIGNED_TO_UNIT`.                                                                        |
| `DELETE` | `/api/v1/organizations/:organizationId/units/:unitId/residents/:membershipId` | Bearer, `ORGANIZATION_ADMIN`                    | Soft-removes (status `INACTIVE`). Audits `RESIDENT_REMOVED_FROM_UNIT`.                                                                   |
| `GET`    | `/api/v1/organizations/:organizationId/residents`                             | Bearer, `ORGANIZATION_ADMIN`                    | Paginated; `search`, `status`.                                                                                                           |
| `POST`   | `/api/v1/organizations/:organizationId/residents`                             | Bearer, `ORGANIZATION_ADMIN`                    | Provisions a resident (+ optional unit assignment). Audits `RESIDENT_MEMBERSHIP_CREATED` (+ `USER_ACTIVATION_CREATED` if a new account). |
| `GET`    | `/api/v1/organizations/:organizationId/residents/:membershipId`               | Bearer, `ORGANIZATION_ADMIN`                    | Single resident membership + assigned units.                                                                                             |
| `PATCH`  | `/api/v1/organizations/:organizationId/residents/:membershipId`               | Bearer, `ORGANIZATION_ADMIN`                    | Status only. Audits `RESIDENT_MEMBERSHIP_UPDATED`.                                                                                       |
| `GET`    | `/api/v1/organizations/:organizationId/gates`                                 | Bearer, `ORGANIZATION_ADMIN`                    | Paginated; `search`, `status`.                                                                                                           |
| `POST`   | `/api/v1/organizations/:organizationId/gates`                                 | Bearer, `ORGANIZATION_ADMIN`                    | Audits `GATE_CREATED`.                                                                                                                   |
| `GET`    | `/api/v1/organizations/:organizationId/gates/:gateId`                         | Bearer, `ORGANIZATION_ADMIN`                    | Includes active guards.                                                                                                                  |
| `PATCH`  | `/api/v1/organizations/:organizationId/gates/:gateId`                         | Bearer, `ORGANIZATION_ADMIN`                    | Audits `GATE_UPDATED`.                                                                                                                   |
| `POST`   | `/api/v1/organizations/:organizationId/gates/:gateId/guards`                  | Bearer, `ORGANIZATION_ADMIN`                    | Assigns a guard to a gate. Audits `GUARD_ASSIGNED_TO_GATE`.                                                                              |
| `DELETE` | `/api/v1/organizations/:organizationId/gates/:gateId/guards/:membershipId`    | Bearer, `ORGANIZATION_ADMIN`                    | Soft-removes. Audits `GUARD_REMOVED_FROM_GATE`.                                                                                          |
| `GET`    | `/api/v1/organizations/:organizationId/guards`                                | Bearer, `ORGANIZATION_ADMIN`                    | Paginated; `search`, `status`.                                                                                                           |
| `POST`   | `/api/v1/organizations/:organizationId/guards`                                | Bearer, `ORGANIZATION_ADMIN`                    | Provisions a guard (+ optional gate assignment). Audits `GUARD_MEMBERSHIP_CREATED` (+ `USER_ACTIVATION_CREATED` if a new account).       |
| `GET`    | `/api/v1/organizations/:organizationId/guards/:membershipId`                  | Bearer, `ORGANIZATION_ADMIN`                    | Single guard membership + assigned gates.                                                                                                |
| `PATCH`  | `/api/v1/organizations/:organizationId/guards/:membershipId`                  | Bearer, `ORGANIZATION_ADMIN`                    | Status only. Audits `GUARD_MEMBERSHIP_UPDATED`.                                                                                          |
| `GET`    | `/api/v1/me/units`                                                            | Bearer, any role                                | Caller's own active unit memberships only.                                                                                               |
| `GET`    | `/api/v1/me/gates`                                                            | Bearer, any role                                | Caller's own active gate assignments only.                                                                                               |

Provisioning responses (`POST .../residents`, `POST .../guards`) include
an `activation` object with `activationUrl` **only** when
`NODE_ENV !== 'production'` — see
[security.md](./security.md#admin-controlled-provisioning-and-account-activation).

### Auth-specific error codes

`AUTH_INVALID_CREDENTIALS`, `AUTH_ACCOUNT_DISABLED`, `AUTH_UNAUTHENTICATED`,
`AUTH_SESSION_REVOKED`, `AUTH_REFRESH_TOKEN_INVALID`,
`AUTH_REFRESH_TOKEN_REUSE_DETECTED`, `AUTH_RATE_LIMITED`,
`AUTH_ORIGIN_MISMATCH`, `AUTH_ACTIVATION_TOKEN_INVALID`, `FORBIDDEN_ROLE`,
`FORBIDDEN_TENANT`, `CONFLICT` — all defined in `packages/types`
(`ErrorCode`) and thrown via typed `AppException` subclasses in
`apps/api/src/common/exceptions/app-exception.ts`, so a client can branch
on `error.code` without parsing `error.message`. `CONFLICT` (HTTP 409) is
used for a duplicate unit/gate code within an organization and for
re-provisioning a user who already has an active membership in that
organization.

## OpenAPI

Not implemented yet. When added, it should generate from the same DTOs
already used for validation/responses rather than ad hoc route comments,
so the spec can't drift from the real implementation.
