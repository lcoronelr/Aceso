# Security

Acceso controls access to physical residential environments and processes
personal data. Security is core functionality, not an add-on. This document
explains the mechanisms; see [threat-model.md](./threat-model.md) for
threat-by-threat analysis.

> **Phase 1 status:** none of the authentication/authorization mechanisms
> below are implemented yet — they land starting Phase 2. This document
> describes the target design agreed in Phase 0 so implementation has a
> single source of truth to build against.

## Authentication

- Residents/admins authenticate with email + password. Passwords are hashed
  with **argon2id** (never plaintext, never reversible encryption).
- Architecture leaves room for passkeys (WebAuthn) and MFA (TOTP) without a
  schema rewrite — `User.mfaEnabled` and a future `MfaCredential` table are
  additive.
- Admin accounts should enable MFA; the platform must not rely on a 4-digit
  PIN as the sole factor for an internet-reachable administrative account.
- Guards authenticate with a real credential (email/username + password),
  not a shared PIN. A short numeric re-auth may be layered **on top of** an
  already-established, strongly authenticated device session (e.g. to
  re-confirm identity mid-shift on a shared kiosk) — never as the
  first-factor login for an internet-accessible account.
- Sessions use short-lived access tokens plus rotating refresh tokens
  (`RefreshToken`, hashed at rest, single-use — reuse of an already-rotated
  token revokes the whole session family as a theft signal).
- No long-term secret is stored in `localStorage`. Access tokens live in
  memory; refresh tokens live in an `HttpOnly`, `Secure`, `SameSite=Strict`
  (or `Lax` where cross-site redirect flows require it) cookie.
- Rate limiting (Redis-backed) applies to login, password reset, and OTP
  endpoints. Account lockout/backoff after repeated failures.
- "Logout all devices" revokes every `SecuritySession`/`RefreshToken` row
  for the user.

## Authorization

- Authentication answers "who is this." Authorization answers "what may
  this identity do, to which organization's data." They are always checked
  separately.
- **`organizationId` is never trusted from client input for authorization
  decisions.** Every request resolves the acting user's organization
  membership(s) and role server-side, then intersects that against the
  resource actually being accessed.
- Authorization policy is centralized (NestJS guards + a policy service),
  not scattered across controllers, and not implemented by hiding buttons
  in the UI.
- Every domain query that touches a tenant-owned table filters by the
  resolved `organizationId` at the data-access layer, so a missing filter
  in one controller cannot silently leak cross-tenant data.
- Guards are scoped to their `GuardGateAssignment` rows; assignment to Gate
  1 does not implicitly grant visibility into another gate's or another
  organization's data.

## Tenant isolation

Tenant isolation is treated as a security boundary, not a convenience
filter:

- Every tenant-owned table has a required `organizationId` foreign key.
- Repository/query-layer helpers require an `organizationId` argument by
  type signature wherever practical, so "forgot to scope the query" fails
  to compile rather than fails silently at runtime.
- Automated tests explicitly attempt cross-tenant reads/writes (Resident A
  vs. Resident B, Admin A vs. Organization B) and assert denial — required
  starting Phase 2, expanded every phase after.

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

| Token                         | Stored as                                                 |
| ----------------------------- | --------------------------------------------------------- |
| Invitation registration token | SHA-256 hash only                                         |
| Access-pass (QR) token        | SHA-256 hash only                                         |
| Refresh token                 | SHA-256 hash only, rotated on use                         |
| Access token (JWT or opaque)  | Not stored server-side beyond session metadata; short TTL |
| Passwords                     | argon2id                                                  |

All tokens are generated with a CSPRNG (`crypto.randomBytes`), never
`Math.random()` or a predictable counter.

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

Redis-backed rate limiting applies to: login, password reset, OTP/MFA
verification, invitation-token lookup (visitor-facing), QR validation, and
manual-lookup search — the last two specifically to prevent enumeration of
valid passes or visitor records.

## Secrets management

- No credential is ever committed to git. `.env.example` documents variable
  names and shapes only, never real values.
- Local development uses `.env` (git-ignored). Staging/production use the
  deployment platform's secret manager.
- The application fails fast at boot if a required environment variable is
  missing or malformed — enforced by `packages/config`'s zod-validated
  environment schema.

## File uploads

Identity-document images (when an organization's policy requires them) are
never stored in PostgreSQL. They go to a private, non-public S3-compatible
bucket via a signed upload URL; access for review is via a short-lived
signed read URL, never a public link. Retention is governed by
`DataRetentionRecord` and is intentionally shorter than general access-log
retention.

## Logging and PII

- Logs are structured JSON with a `requestId` and, where practical, a
  correlation ID.
- A log-sanitization layer strips/redacts: passwords, session tokens, raw
  QR/invitation tokens, full document numbers, signed URLs, and other
  fields flagged sensitive in the shared logging utility, before any log
  line is emitted.
- Audit logs (`AuditEvent`) are the durable, queryable record of
  security-relevant actions and are append-only at both the application
  and database-role level — no role has UPDATE/DELETE grants on that table.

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
