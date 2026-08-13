# API Conventions

> **Phase 2 status:** `/api/v1/auth/*` (below) and a minimal
> `/api/v1/organizations/:organizationId/members` resource — used
> specifically to exercise the authorization guards — are implemented.
> `GET /health` and `GET /health/ready` stay unprefixed (Phase 1). Every
> other resource group below is the agreed convention for the phase that
> implements it.

## Versioning

All application endpoints are namespaced under `/api/v1`. Breaking changes
ship as `/api/v2` rather than mutating v1 behavior in place.

## Resource groups

```text
/auth
/organizations
/units
/residents
/visitors
/invitations
/access-passes
/access-events
/gates
/guards
/devices
/vehicles
/policies
/audit
/notifications
```

## Contracts, not Prisma models

Controllers never return a Prisma model directly. Every response is a DTO
defined in `packages/types`/`packages/validation`, so internal schema
changes don't silently become public API changes, and so sensitive columns
(password hashes, token hashes) can never leak by omission.

## Pagination

Cursor-based pagination for list endpoints:

```json
{
  "data": [ ... ],
  "pagination": { "nextCursor": "opaque-cursor-or-null", "limit": 25 }
}
```

Query params: `limit` (bounded, default 25, max 100), `cursor`.

## Filtering and sorting

Filterable/sortable fields are explicitly allow-listed per endpoint (never
arbitrary field passthrough) to avoid accidentally exposing internal column
names or enabling expensive unindexed queries. Convention: `?status=ACTIVE`
for filters, `?sort=-createdAt` for sorting (`-` prefix = descending).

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

### Implemented endpoints (Phase 2)

| Method | Path                                                          | Auth                                            | Notes                                             |
| ------ | ------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------- |
| `POST` | `/api/v1/auth/login`                                          | Public, rate-limited                            | Body: `{ email, password }`. Sets refresh cookie. |
| `POST` | `/api/v1/auth/refresh`                                        | Public, rate-limited, requires trusted `Origin` | Reads refresh cookie, rotates it.                 |
| `POST` | `/api/v1/auth/logout`                                         | Bearer access token                             | Revokes the current session.                      |
| `POST` | `/api/v1/auth/logout-all`                                     | Bearer access token                             | Revokes every session for the user.               |
| `GET`  | `/api/v1/auth/me`                                             | Bearer access token                             | Current user + active memberships.                |
| `GET`  | `/api/v1/organizations/:organizationId/members`               | Bearer, `ORGANIZATION_ADMIN` in that org        | Lists members.                                    |
| `GET`  | `/api/v1/organizations/:organizationId/members/:membershipId` | Bearer, admin or self                           | Single member.                                    |

### Auth-specific error codes

`AUTH_INVALID_CREDENTIALS`, `AUTH_ACCOUNT_DISABLED`, `AUTH_UNAUTHENTICATED`,
`AUTH_SESSION_REVOKED`, `AUTH_REFRESH_TOKEN_INVALID`,
`AUTH_REFRESH_TOKEN_REUSE_DETECTED`, `AUTH_RATE_LIMITED`,
`AUTH_ORIGIN_MISMATCH`, `FORBIDDEN_ROLE`, `FORBIDDEN_TENANT` — all defined
in `packages/types` (`ErrorCode`) and thrown via typed `AppException`
subclasses in `apps/api/src/common/exceptions/app-exception.ts`, so a
client can branch on `error.code` without parsing `error.message`.

## OpenAPI

Not implemented yet. When added, it should generate from the same DTOs
already used for validation/responses rather than ad hoc route comments,
so the spec can't drift from the real implementation.
