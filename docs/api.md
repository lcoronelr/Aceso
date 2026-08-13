# API Conventions

> **Phase 1 status:** only `GET /health` and `GET /health/ready` exist
> today. Everything else below is the agreed convention for Phase 2+
> endpoints so every domain module follows the same shape from the start.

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

Bearer access token (short-lived) in the `Authorization` header for
API calls from the SPA after login; the refresh token lives only in an
`HttpOnly` cookie and is never readable by JavaScript. Visitor-facing
endpoints (invitation lookup, registration, pass display) are
token-in-URL-path authenticated (the opaque invitation/pass token itself)
and require no account.

## OpenAPI

The NestJS API generates OpenAPI/Swagger documentation from decorators,
served at `/api/docs` in non-production environments. Keeping annotations
on DTOs (not ad hoc route comments) is what keeps this synchronized with
the real implementation.
