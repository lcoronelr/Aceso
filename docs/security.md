# Security model

This document describes implemented boundaries and operator responsibilities. It is not
a certification or a claim that a scan can replace physical gate procedures.

## Credentials and setup

No maintainer credentials are required. Local setup generates distinct secrets and a
private demo password. The demo seed only accepts development, loopback databases without
non-demo users. Real installation bootstrap requires an empty database and an operator
terminal; it never promotes or resets existing accounts.

`.env`, `.local`, snapshots, private keys, and exports must remain private. Example variables
are placeholders. Test fixtures are synthetic and must never be used as deployment values.
Secrets must not enter browser `NEXT_PUBLIC_` settings, public logs, or Docker build layers.

## Authentication and sessions

Passwords are hashed with Argon2id. Access JWTs are short-lived, refresh tokens rotate,
and refresh reuse triggers session revocation. Refresh cookies are HTTP-only and restricted
to the auth path, with secure settings in deployed environments. Logout and password reset
revoke sessions. Origin guards, trusted-origin requirements, and rate limits protect
sensitive endpoints; do not remove them for a fork's convenience.

Activation and recovery tokens are separately generated, hashed in the database, expiring,
and single-use. Recovery returns the same public response regardless of account existence;
tokens are never returned to a recovery requester. Reset completion atomically claims the
token, updates the password, and revokes outstanding sessions/tokens.

## Manual delivery

Manual mode writes activation/recovery messages to an owner-only directory and files.
This is privileged operator storage, not a public mailbox endpoint. The operator must
verify recipient identity, deliver links securely, and delete handled/expired files.
The application does not automatically purge this directory. A copy of a token-bearing
message remains sensitive even if the database stores only a hash.

Provisioning responses can include activation links for the authorized administrator;
handle these as temporary credentials. Manual delivery is explicitly labeled and never
reported as sent email. Development capture mode is not permitted in deployed environments.

## Organization and gate boundaries

Roles come from active organization memberships. Resident actions are restricted to their
units; guard actions require active gate assignments in the same organization. Installation
administrators have privileged cross-community visibility, with sensitive access audited.
Client-provided IDs never substitute for authorization checks.

## Pass validation and admission

Invitation registration and admission revalidate server state. Scanning alone does not
redeem a pass. Entry checks validity, revocation, visitor blocking, usage limits, recurring
schedule, gate access, and required identity decisions. Atomic writes and idempotency
prevent repeated or concurrent confirmation from admitting a single-use pass twice.

Pass URLs are bearer capabilities. Do not post them in logs, analytics, screenshots, or
issues. Expired/revoked passes must not be treated as valid based on a cached screen.
The app is online-only for admission and does not track exits/current occupancy.

## Personal information

Document lookup uses a keyed hash and masked suffix; full document numbers are not stored.
Other fields, visitor names, contact details, audit IPs, and database backups remain personal
data. Query scoping, role checks, redaction, and private hosting all matter.
General data retention/deletion is operator-managed. Do not claim automatic 90-day deletion.
Customize notice text and synchronize its version constants before collecting real data.

## Infrastructure and audit

Use HTTPS, private database/cache networks, unique secrets, restricted CORS, and correctly
configured trusted proxies. Rate limits depend on the actual client IP and Redis. Audit
metadata is redacted; recording is best-effort and failures must be monitored.
Back up privately and test restoration separately. Read [operations](operations.md).

## Validation and reporting

Unit, integration, and browser tests cover authentication, tenant isolation, token reuse,
entry concurrency, and permission failures. Tests do not prove all deployments safe.
Review dependency and secret-scan results in CI. Use private vulnerability reporting if
the repository owner enables it; never disclose credentials or exploit details publicly.

Removing a secret from current files does not remove old commits, tags, releases, logs,
or copies. Rotate exposed credentials and choose a reviewed history-cleaning/publication
process before making a previously private project public.
