# Threat Model

Format per threat: **Threat → Impact → Mitigation → Residual risk.**
Scope: the visitor-access workflow described in
[product.md](./product.md) and [architecture.md](./architecture.md). This
is a living document, revisited every phase and specifically during Phase 9
hardening.

## 1. Stolen / photographed QR

**Impact:** an unauthorized person could gain physical entry by replaying a
photograph of a legitimate visitor's QR before the real visitor arrives.
**Mitigation:** short validity windows; server-authoritative, single-use
redemption enforced transactionally; full scan-attempt audit logging;
optional organization policy requiring the guard to check a presented
physical ID against the displayed name; revocation available to
resident/admin at any time.
**Residual risk:** a single-use pass can still be redeemed by whoever
presents it first if the legitimate visitor hasn't arrived yet and no
identity check is required. Higher-security organizations should enable the
identity-check policy; a future rotating/dynamic-QR mode (documented, not
built for MVP) would further reduce this.

## 2. QR replay after use

**Impact:** attempt to reuse an already-consumed single-use pass.
**Mitigation:** pass state (`USED`, `MAX_USES_REACHED`) is checked
server-side on every validation; a used token can never transition back to
valid.
**Residual risk:** none beyond correct implementation; covered by
concurrency and replay tests starting Phase 6.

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
integration-based check but nothing writes them yet; organization
policy can require the guard to visually check a presented physical
document once gate scanning exists (Phase 6).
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
**Mitigation:** guard accounts are scoped to assigned gates only via
`GuardGateAssignment`; every entry decision creates an `AccessEvent` +
`AuditEvent` tied to the guard's identity; devices/sessions are revocable
by an admin.
**Residual risk:** a compromised guard session can approve entries until
revoked; audit trail supports after-the-fact detection and response, not
prevention.

## 6. Malicious guard (insider threat)

**Impact:** a legitimate guard deliberately admits an unauthorized visitor
or performs unwarranted manual overrides.
**Mitigation:** manual overrides require recording the approving person's
identity; all admissions (including manual) are audited with actor,
reason, and timestamp; admins can review access history per gate/guard.
**Residual risk:** the system can detect and attribute insider misuse after
the fact; it cannot physically prevent a guard from opening a gate outside
the system. This is an operational/HR control, not purely technical.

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
Manual-lookup search and QR _scan validation_ (as opposed to the
visitor-facing pass resolution already covered here) get the equivalent
treatment starting Phase 6.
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
**Mitigation:** `Device` registry with admin-revocable status; sessions
expire; no long-lived secret is stored in `localStorage`; admins can force
logout of all sessions for a user or revoke a specific device.
**Residual risk:** window between theft and revocation; mitigated by short
session lifetimes and device revocation, not eliminated.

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
**Mitigation:** Prisma parameterized queries exclusively; no raw string-
concatenated SQL; input validated with zod before reaching the data layer.
**Residual risk:** minimal, contingent on never introducing raw SQL without
parameter binding — enforced by code review discipline and lint rules
where practical.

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
**Mitigation:** implemented since Phase 2 — `SameSite=Strict` (`Secure`
in production) on the refresh cookie; `POST /auth/refresh` (the one
endpoint authenticated via ambient cookie rather than an `Authorization`
header, the classic CSRF shape) additionally requires
`@RequireTrustedOrigin()` (`OriginCheckGuard`), rejecting the request
unless its `Origin`/`Referer` matches the configured `APP_URL`; strict
CORS configuration (`app.enableCors({ origin: env.APP_URL, credentials:
true })`). Every other mutating endpoint authenticates via the
`Authorization` header, which a cross-site request cannot forge. See
[security.md](./security.md#csrf).
**Residual risk:** low; contingent on every future cookie-authenticated
endpoint remembering to apply the same Origin check — not automatic for
a newly added route.

## 15. File upload abuse

**Impact:** malicious file uploaded as an "ID document image" (malware,
oversized file, path traversal, content-type spoofing).
**Mitigation:** uploads go directly to private object storage via signed
URLs, never through application disk storage; content-type and size are
validated; files are never served from a path an attacker could traverse
into.
**Residual risk:** virus/malware scanning of uploaded documents is not in
MVP scope; tracked as a Phase 9+ hardening item if document upload ships.

## 16. Admin misuse

**Impact:** an Organization Admin or Platform Super Admin accesses
resident/visitor data beyond operational need.
**Mitigation:** all sensitive-data access by super admins is audited
(`AuditEvent`); organization admins are scoped to their own organization
only; least-privilege role design.
**Residual risk:** privileged roles retain legitimate broad access within
their scope by necessity; audit logging supports detection and
accountability rather than prevention.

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

## Explicitly future / not yet mitigated

- **Rotating/dynamic QR codes** — documented as a future enhancement for
  higher-security organizations; not built for MVP to avoid
  over-engineering before the online flow is proven reliable.
- **Government ID database verification** — no such integration exists;
  the product must never claim it does.
- **Malware scanning of uploaded documents** — tracked, not MVP.
