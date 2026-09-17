# Threat Model

Format per threat: **Threat → Impact → Mitigation → Residual risk.**
Scope: the visitor-access workflow described in
[product.md](./product.md) and [architecture.md](./architecture.md). This
is a living document, revisited every phase and specifically during Phase 9
hardening.

## 1. Stolen / photographed QR

**Impact:** an unauthorized person could gain physical entry by replaying a
photograph of a legitimate visitor's QR before the real visitor arrives.
**Mitigation: implemented as of Phase 6** — short validity windows
(copied from the invitation's visit window); server-authoritative,
single-use redemption enforced transactionally (see
[security.md "Entry transaction & concurrency"](./security.md#entry-transaction--concurrency));
every scan/entry/exit/denial attempt against a _known_ pass creates an
`AccessEvent` tied to the guard who acted; `OrganizationPolicy.requireGateIdentityCheck`
(default `true`) requires the guard to check a presented physical ID
against the pass details before entry can be confirmed at all —
enforced server-side, not just as UI copy; revocation is available to
the resident at any time and takes effect immediately (see
[security.md "Gate security"](./security.md#gate-security-phase-6)).
**Residual risk:** a single-use pass can still be redeemed by whoever
presents it first if the legitimate visitor hasn't arrived yet and the
organization has opted out of the identity-check policy. Higher-security
organizations should keep the identity-check policy enabled; a future
rotating/dynamic-QR mode (documented, not built for MVP) would further
reduce this.

## 2. QR replay after use

**Impact:** attempt to reuse an already-consumed single-use pass.
**Mitigation: implemented as of Phase 6.** `AccessPass.status`/`useCount`
are checked and updated atomically, server-side, inside the same
transaction as redemption — a used token can never transition back to
valid, and no read-then-write window exists for a second confirmation to
exploit. See
[security.md "Entry transaction & concurrency"](./security.md#entry-transaction--concurrency)
and the concurrency tests in `apps/api/test/security.e2e-spec.ts`
("two simultaneous confirmations of the same SINGLE_USE pass produce
exactly one success").
**Residual risk:** none beyond correct implementation; covered by
dedicated concurrency and replay integration tests, verified stable
across repeated runs.

## 3. Visitor impersonation at registration

**Impact:** a visitor self-reports a false name/document.
**Mitigation:** **implemented as of Phase 5** — `VisitorIdentity.verificationStatus`
is written as `SELF_REPORTED` and nothing else; no API response or UI
copy ever describes a typed document as "verified." Document numbers
aren't even stored in a form that could later be misrepresented as
verified — only a masked last-4 and a keyed lookup hash exist (see
[security.md "Document data security"](./security.md#document-data-security)).
`DOCUMENT_PRESENTED_AT_GATE`/`DOCUMENT_VERIFIED`/
`EXTERNAL_VERIFICATION` exist in the enum for a future guard-side or
integration-based check but nothing writes them yet. **As of Phase 6**,
organization policy (`requireGateIdentityCheck`, default `true`) can —
and by default does — require the guard to visually check a presented
physical document before entry can be confirmed; the guard's own
`MATCHED`/`MISMATCH`/`NOT_PRESENTED` observation is recorded on the
`AccessEvent` (`identityCheckResult`), but this is a separate field from
`VisitorIdentity.verificationStatus`, which still never advances past
`SELF_REPORTED` — a guard's gate-side check is not (yet) fed back into
the registration-time identity record.
**Residual risk:** self-reported identity is inherently unverifiable
online without a real ID-verification integration, which is explicitly out
of MVP scope and must not be implied to users.

## 4. Compromised resident account

**Impact:** attacker creates fraudulent invitations for a resident's unit.
**Mitigation:** rate-limited login, password hashing, session
expiration/rotation, audit trail of invitation creation
(`INVITATION_CREATED`/`INVITATION_REVOKED`), resident-visible history of
their own invitations (`GET /me/invitations`), revocation available
(`POST /me/invitations/:id/revoke`) — all implemented as of Phase 4.
Organization-level policy additionally caps how many active invitations
one resident can hold at once (`maxActiveInvitationsPerResident`,
default 20), bounding the damage a single compromised session can do
before detection even without MFA.
**Residual risk:** an attacker with valid resident credentials can still
create real invitations (up to the policy cap) until the compromise is
detected; MFA (architected for, not MVP-mandatory for residents) reduces
likelihood.

## 5. Compromised guard account

**Impact:** attacker gains gate-scanning capability.
**Mitigation: guard-gate scoping implemented as of Phase 6** — guard
accounts are scoped to assigned gates only via `GuardGateAssignment`,
re-verified server-side on every single scan/entry/exit call (never
cached); every entry/exit/denial decision creates an `AccessEvent` +
`AuditEvent` tied to the guard's `userId`/`membershipId`; sessions are
revocable by an admin (`POST /auth/logout-all`-equivalent admin action;
per-guard forced logout is not yet a dedicated admin UI action).
**Residual risk:** a compromised guard session can approve entries at
that guard's assigned gate(s) until the session is revoked; a dedicated
`Device` registry (per-physical-device revocation, distinct from
per-session) remains a later-phase item — see Threat 9. Audit trail
supports after-the-fact detection and response, not prevention.

## 6. Malicious guard (insider threat)

**Impact:** a legitimate guard deliberately admits an unauthorized visitor
or performs unwarranted manual overrides.
**Mitigation:** every admission decision — `AUTHORIZED` or explicit
`GUARD_DENIED` rejection — is audited with actor (`guardUserId`/
`guardMembershipId`), reason, and timestamp; admins can review access
history per gate/guard via the tenant-scoped access log
(`GET /organizations/:organizationId/access`, implemented Phase 6).
**A true manual-override path (admitting a visitor with no valid pass
at all) is explicitly _not_ implemented** — `MANUAL_ENTRY`/`MANUAL_EXIT`
exist only as unused `AccessEventType` enum values, deliberately not
wired to any endpoint, precisely to avoid building an unrestricted
bypass mechanism prematurely; see
[security.md "Denied events"](./security.md#denied-events) and
[database.md](./database.md#accessevent--implemented-phase-6). Every
Phase 6 admission requires a real, valid `AccessPass`.
**Residual risk:** the system can detect and attribute insider misuse after
the fact for every admission it processes; it cannot physically prevent
a guard from opening a gate outside the system entirely (a physical/
operational control, not a software one). This is an operational/HR
control, not purely technical.

## 7. Enumeration attacks

**Impact:** brute-forcing invitation tokens, QR tokens, or manual-lookup
search to discover valid visitors/units.
**Mitigation:** tokens are CSPRNG-generated (256 bits) with sufficient
entropy and stored only as hashes; Redis-backed rate limiting on token
lookup, QR validation, and manual-lookup search endpoints; manual lookup
uses constrained partial matching and never returns an entire visitor
database. **Implemented as of Phase 4 for invitation tokens**
specifically: `GET /invitations/resolve/:token` always returns HTTP 200
with a `state` field rather than a 404 for "not found" — varying HTTP
status by outcome is itself an enumeration oracle — and collapses
"doesn't exist," "malformed," and "wrong organization" into the same
`INVALID` state and response shape, indistinguishable from the outside.
It is rate-limited at 30 requests / 5 minutes per IP. See
[security.md](./security.md#enumeration-safe-token-resolution).
**Implemented as of Phase 5 for access-pass tokens too**:
`GET /access-passes/resolve/:token` follows the identical always-200,
collapsed-`INVALID` design (same 30/5-min-per-IP rate limit), and the
registration endpoint itself (`POST /invitations/:token/register`, 10/5
min per IP) is rate-limited against brute-forcing a valid but
not-yet-registered invitation token via repeated registration attempts.
**As of Phase 6**, guard-facing QR scanning
(`POST /security/gates/:gateId/scan`) is not itself an enumeration
surface in the same sense as the public endpoints above: it requires an
authenticated, gate-assigned guard session (see
[security.md "Guard authorization"](./security.md#guard-authorization)),
is rate-limited per authenticated guard (120/5 min), and every attempt
is implicitly attributable to a specific guard/gate — a materially
different threat model from an anonymous public GET. Manual-lookup
search remains a later-phase item.
**Residual risk:** rate limiting bounds but does not eliminate slow,
distributed enumeration attempts; monitored via failed-lookup metrics
(Phase 9).

## 8. Cross-tenant data access

**Impact:** Organization A user reads or writes Organization B's data.
**Mitigation:** `organizationId` is always resolved server-side from
authenticated membership, never trusted from client input; every
tenant-owned query is filtered by resolved `organizationId`; automated
cross-tenant-access tests are required from Phase 2 onward.
**Residual risk:** a missed authorization check in a new endpoint is the
most likely realistic failure mode; mitigated by centralized authorization
policy plus mandatory tests rather than per-endpoint discipline alone.

## 9. Stolen scanner device

**Impact:** a physical guard device (phone/tablet) is stolen while
authenticated.
**Mitigation today:** short-lived (15 min) access tokens; no long-lived
secret is stored in `localStorage` (see
[security.md "Authentication"](./security.md#authentication)); an admin
can revoke the guard's `Session` (existing `logout-all`-style
mechanism), which takes effect immediately since every request
re-checks the `Session` row, not just the JWT.
**Not yet implemented:** a dedicated per-physical-device `Device`
registry (distinct from `Session`) with device-level, not just
session-level, revocation — this is the schema's target design (see
[database.md](./database.md), `Device` model) but has no rows or admin
UI in Phase 6.
**Residual risk:** window between theft and an admin noticing and
revoking the session; mitigated by short session lifetimes, not
eliminated, and today requires a human to notice and act rather than a
device-specific "report stolen" flow.

## 10. Offline scanner abuse

**Impact:** a scanner operating in degraded/offline mode admits visitors
using stale or maliciously crafted local data.
**Mitigation:** (Phase 6+, design-only for now) offline cache is signed,
encrypted, and time-bounded to a short upcoming window per gate; offline
admission is an explicit, opt-in organization policy, not a silent
fallback; a clear ONLINE/OFFLINE indicator is always shown; offline events
reconcile against server state once connectivity returns.
**Residual risk:** offline mode is inherently less authoritative than
online validation by design; the mitigation is minimizing the exposure
window and requiring organizations to explicitly accept that trade-off. A
detailed design document precedes implementation, per the spec.

## 11. API brute force

**Impact:** credential stuffing or brute force against login/reset/MFA
endpoints.
**Mitigation:** Redis-backed rate limiting, exponential backoff/lockout,
audited failed-login events.
**Residual risk:** distributed low-and-slow attacks are harder to rate-limit
purely per-IP; monitored via failed-login metrics/alerting (Phase 9).

## 12. SQL injection

**Impact:** database compromise via unsanitized input.
**Mitigation:** Prisma parameterized queries almost exclusively; where
raw SQL is unavoidable, parameter binding only, never string
concatenation. **As of Phase 6**, exactly one narrowly-scoped raw SQL
statement exists in the entire codebase — the atomic entry-redemption
`UPDATE` in `SecurityService.confirmEntry`
(`apps/api/src/security/security.service.ts`), needed because Prisma's
query builder cannot express its conditional `SET status = CASE WHEN
... END`. It is built via Prisma's `Prisma.sql` tagged template, which
parameterizes every interpolated value (`${pass.id}`,
`${context.organizationId}`) — no string concatenation of user input
anywhere in the query — and is covered by the same integration tests as
every other entry-confirmation path. See
[security.md "Entry transaction & concurrency"](./security.md#entry-transaction--concurrency)
for the full statement and why it's the one deliberate exception to
"Prisma's query builder, not raw SQL." **As of Phase 7**, a second
narrowly-scoped, fully-parameterized raw statement exists —
`AccessService.currentVisitors`'s `DISTINCT ON ("accessPassId")` query,
needed because Prisma's query builder has no `DISTINCT ON` equivalent.
Same discipline: `Prisma.sql` tagged template, only `${organizationId}`
interpolated, no string concatenation.
**Residual risk:** minimal, contingent on never introducing _unparameterized_
raw SQL — enforced by code review discipline and this document's
explicit callout of both existing exceptions, so any future raw SQL
addition is a deliberate, reviewed decision rather than a quiet
accumulation.

## 13. XSS

**Impact:** injected script in visitor/resident-controlled fields
(names, notes) executes in another user's browser.
**Mitigation:** React's default output escaping; no
`dangerouslySetInnerHTML` without explicit sanitization; CSP headers;
input length/character validation on free-text fields.
**Residual risk:** low, contingent on avoiding unsafe HTML injection points
introduced later; covered by security-focused code review.

## 14. CSRF

**Impact:** a malicious site triggers a state-changing request using an
authenticated user's browser session.
**Mitigation:** implemented since Phase 2 — the refresh cookie is
`SameSite=Strict`/`Secure` locally, but `SameSite=None`/`Secure` in any
real deployment (the first real staging deploy proved the web app
and API are genuinely cross-site there — see
[security.md "Cookies"](./security.md#cookies-phase-7-review-samesite-revisited-after-the-first-real-staging-deploy)),
so `POST /auth/refresh` (the one endpoint authenticated via ambient
cookie rather than an `Authorization` header, the classic CSRF shape)
leans on `@RequireTrustedOrigin()` (`OriginCheckGuard`) as its real
defense, not a backstop: it rejects the request unless its
`Origin`/`Referer` matches an entry in `getAllowedOrigins()`; strict
CORS configuration — **as of Phase 7**, `origin: [env.APP_URL,
...ADDITIONAL_CORS_ORIGINS]`, still never a wildcard even when a second
origin is configured for a multi-domain deployment (see
[security.md "CORS"](./security.md#cors-phase-7)). Every other mutating
endpoint authenticates via the `Authorization` header, which a cross-site
request cannot forge. See [security.md](./security.md#csrf).
**Residual risk:** low; contingent on every future cookie-authenticated
endpoint remembering to apply the same Origin check — not automatic for
a newly added route.

## 15. File upload abuse

**Impact:** malicious file uploaded as an "ID document image" (malware,
oversized file, path traversal, content-type spoofing).
**Status: not applicable yet — no file upload feature exists in the
product today.** There is no ID-document-image upload anywhere; the one
file-like field shipped so far, `Organization.logoUrl`, is a plain URL
string an admin types in, not an upload (see its schema comment).
**Planned mitigation, if/when upload ships:** uploads go directly to
private object storage via signed URLs, never through application disk
storage; content-type and size are validated; files are never served
from a path an attacker could traverse into.
**Residual risk:** virus/malware scanning of uploaded documents is not in
MVP scope; tracked as a Phase 9+ hardening item if document upload ships.

## 16. Admin misuse

**Impact:** an Organization Admin or Platform Super Admin accesses
resident/visitor data beyond operational need, or silently weakens the
organization's own security posture (e.g. disabling the gate identity
check, or drastically loosening invitation limits) without accountability.
**Mitigation:** all sensitive-data access by super admins is audited
(`AuditEvent`); organization admins are scoped to their own organization
only; least-privilege role design. **As of Phase 7**, every
`/admin/settings` change (general organization settings and every
`OrganizationPolicy` field, including `requireGateIdentityCheck`) is
audited with a before/after diff of exactly which fields changed
(`ORGANIZATION_SETTINGS_UPDATED`/`ORGANIZATION_POLICY_UPDATED` — see
[security.md](./security.md#logging-and-pii)), visible to that
organization's own admins via `/admin/audit`. Boundary validation
(`updateOrganizationPolicySchema`) additionally prevents an admin from
setting a value so extreme it stops being an operational choice and
starts being a functional break — e.g. `maxInvitationDurationHours` is
bounded to [1, 168], not [1, unbounded].
**Residual risk:** privileged roles retain legitimate broad access within
their scope by necessity, including the ability to weaken their own
organization's security policy (e.g. turning off the gate identity
check) — audit logging supports detection and accountability rather than
prevention of an admin's own authorized choices for their own
organization.

## 17. Database leak / breach

**Impact:** direct database compromise exposes stored data.
**Mitigation:** hashed passwords and tokens throughout (no raw secrets to
leak); least-privilege database roles; secrets outside of git; backups
encrypted at rest per hosting provider configuration. **As of Phase 5**,
identity document numbers specifically are not a "candidate for
application-level encryption" that was deferred — they're deliberately
never stored in a retrievable form at all (plaintext or encrypted): only
a 4-character masked hint and a keyed-HMAC lookup hash exist, so a full
database dump does not expose full document numbers regardless of
encryption-at-rest configuration. See
[security.md "Document data security"](./security.md#document-data-security).
**Residual risk:** any breach still exposes other non-hashed personal
data (names, phone numbers, dates of birth where collected) — bounded by
data minimization policy and retention windows, not eliminated by
hashing/encryption alone for data the application must read in normal
operation.

## 18. Notification cross-tenant/cross-user disclosure (Phase 7)

**Impact:** a resident reads another resident's notification (visitor
name, gate, timestamp — not highly sensitive individually, but still
another household's visitor activity), or a queued notification's
`payload` accidentally contains something more sensitive than intended.
**Mitigation:** every `NotificationsService` query filters by
`recipientUserId: <the authenticated caller's own id>` at the database
level — there is no code path that accepts a caller-supplied user id for
notification list/read/preferences endpoints, so guessing another
notification's id yields 404, not another user's data (verified by a
dedicated integration test, "cannot mark another user notification as
read"). `payload` is populated only from small, structured, pre-approved
fields (visitor first name, gate name, unit label, timestamp) at the
exact call sites that queue a notification — never a raw request body,
never a full document number, never a token. See
[security.md "Notification reliability"](./security.md#notification-reliability-phase-7-email-channel-removed-post-phase-7).
**Residual risk:** low; contingent on future notification types continuing
to construct `payload` explicitly field-by-field rather than passing
through an object built elsewhere in the call stack, which could
accidentally widen what ends up in a payload.

## Explicitly future / not yet mitigated

- **Rotating/dynamic QR codes** — documented as a future enhancement for
  higher-security organizations; not built for MVP to avoid
  over-engineering before the online flow is proven reliable.
- **Government ID database verification** — no such integration exists;
  the product must never claim it does.
- **Malware scanning of uploaded documents** — tracked, not MVP.
