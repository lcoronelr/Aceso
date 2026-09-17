# Product Overview

> **Implementation status (through Phase 7, plus the post-Phase-7
> platform super admin board):** organization admins can
> securely manage units, residents, gates, and security guards through a
> real admin UI, with admin-controlled provisioning (no public
> self-registration) and residents/guards able to self-serve only their
> own unit/gate assignments (Phase 3). As of Phase 4, a resident can
> create a secure visitor invitation for a unit they're an active
> resident of, get a shareable registration link, view/revoke their own
> invitations, and organization-level invitation policy (duration limits,
> how far in advance, etc.) is enforced server-side. As of Phase 5, a
> visitor who opens that link completes a policy-driven registration
> form (no account required), the invitation atomically becomes
> `REGISTERED`, and a secure, opaque-token `AccessPass` is issued and
> shown to the visitor as a mobile-friendly QR code they can return to.
> As of Phase 6, a guard logs in, is authorized against their assigned
> gate(s), scans that QR with their device camera (scanning alone never
> consumes it), sees a server-authoritative AUTHORIZED/DENIED result,
> optionally completes a physical identity check, and confirms entry in
> an atomic, race-safe, idempotent transaction — the pass becomes
> unusable once a single-use pass is redeemed, a day-pass supports
> repeated entry within its window, and the resident/admin can see the
> resulting activity. The guard portal is entry-only by design — the
> product deliberately doesn't scan visitors on the way out (see
> [architecture.md](./architecture.md#current-status)'s "Entry-only
> guard portal" note). As of Phase 7, an org admin can edit general
> organization settings and invitation/registration policy, see an
> operational dashboard and a tenant-scoped audit trail, and residents
> get in-app notifications (visitor registered/entered, pass revoked)
> with per-type channel preferences. Post-Phase-7, a platform super
> admin has a mostly-read-only cross-organization board (`/platform`)
> plus the one write action: onboarding a brand-new organization and
> its first admin. **Offline/degraded scanning, gate hardware
> integration, automatic gate opening, recurring visitor access, and
> object storage/file uploads remain out of scope** — see
> [architecture.md](./architecture.md#current-status) for exactly what's
> built.

## Working name

**Acceso** — a temporary internal codename for a condominium digital access
platform. The name is isolated to branding/config so it can be renamed later
without touching business logic.

## Problem

Residential communities (condominiums, gated neighborhoods, apartment
complexes) in Nicaragua and, eventually, the wider Latin American market
currently manage visitor access with paper notebooks, phone calls to
residents, and manual transcription of names and license plates at the gate.
This is slow, error-prone, unauditable, and creates friction for residents,
visitors, and guards alike.

## Users

| User                     | Summary                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Platform Super Admin** | Internal Acceso staff. Mostly-read-only cross-organization board (`/platform`) — every condominium, its houses, and its activity, at a glance — plus the one write action, onboarding a brand-new organization and inviting its first Organization Admin. Every access is audited (`PLATFORM_ADMIN_SENSITIVE_ACCESS`); does not manage an individual condo's day-to-day settings, that stays with its own Organization Admin. |
| **Organization Admin**   | Condominium administrator. Manages units, residents, guards, gates, policies, blocklists, vehicles, reports, and audit records for their organization only.                                                                                                                                                                                                                                                                   |
| **Resident**             | Invites visitors, manages their own recurring access and vehicles, sees their own visitor history and arrival notifications. Cannot see other residents' data.                                                                                                                                                                                                                                                                |
| **Security Guard**       | Scans QR passes at assigned gates, performs manual lookup, confirms/denies entry. Entry-only — the product deliberately doesn't track exits (see docs/architecture.md). Sees only what is required to do gate duty.                                                                                                                                                                                                           |
| **Visitor**              | No permanent account required. Interacts only through a secure, single-purpose invitation URL.                                                                                                                                                                                                                                                                                                                                |

## Core workflow (MVP)

```
Resident invites visitor
   -> secure link generated
   -> link shared (copy / Web Share / WhatsApp)
   -> visitor opens link on their own phone, no app install
   -> visitor registers minimal required identity data
   -> secure, opaque QR access pass issued
   -> visitor arrives at gate
   -> guard scans QR
   -> server authoritatively validates pass (tenant, time, status, use count, blocklist)
   -> guard sees AUTHORIZED (green) or DENIED (red) with reason
   -> guard confirms entry (transactional, race-safe)
   -> access event + audit event recorded
   -> resident is notified their visitor arrived
```

## MVP scope

In scope for the first release:

- Organization / unit / resident / guard / gate administration
- Single-use, day-pass, and recurring invitation types (backend models
  support more types; UI exposes only these three initially)
- Visitor self-registration without an account
- Secure opaque QR access passes, server-authoritative validation
- Guard scanning UI with manual-lookup fallback
- Transactional, race-safe entry confirmation
- Resident/admin visibility into access history
- Append-only audit log for security-sensitive actions
- Strict multi-tenant isolation

Explicitly out of scope until later phases (see [architecture.md](./architecture.md)
for the phased roadmap): offline/degraded scanning, event passes with bulk
generation, dynamic/rotating QR codes, license-plate recognition, RFID/NFC,
payments, amenity reservations, package management, contractor management,
white-labeling, and native mobile apps.

## Notifications (Phase 7; email scope narrowed post-Phase-7)

A resident receives an in-app notification (`/resident/notifications`,
with an unread-count badge in the nav) for: a visitor registering for
their invitation, that visitor entering, and their own access pass being
revoked. Each resident controls which of these they get via preferences
on the same page. (A `VISITOR_EXITED` preference still exists in the UI
but the product has no exit-tracking code path left to ever trigger it
— see docs/architecture.md's guard-portal note — so it's inert, not
deleted, pending a small follow-up cleanup.)

There is no push delivery: an in-app notification, like every other
screen in this app, is only fetched on load/navigation plus a ~20s
polling timer (see docs/architecture.md "Live-ish data" — the app has no
websocket/SSE infrastructure). A resident sees a new notification within
that window, not instantly.

**Everyday notifications are IN_APP only.** A product decision retired
email as a notification channel entirely (`emailEnabled` preference and
the `EMAIL` value of `NotificationChannel` were both removed — see
schema.prisma's doc comment on that enum) in favor of WhatsApp, which
residents actually use day to day in Nicaragua. **WhatsApp automated
sending is architected-only** — `WHATSAPP` exists in the
`NotificationChannel` enum so a real integration doesn't need a schema
migration, but no code path creates a WhatsApp notification yet. A real
integration would require the official Meta WhatsApp Business Platform
Cloud API with a verified business phone number and permanent access
token — credentials this pilot does not have; no scraping or unofficial
automation will ever be used to fake this. This is separate from, and
does not replace, the existing resident-initiated "Compartir por
WhatsApp" button on the invitation-detail screen, which just opens a
`wa.me` share link and keeps working exactly as before.

**Email survives for exactly one thing: account activation.** The
activation link every admin-provisioned resident/guard/organization-admin
receives is sent, best-effort, via `EmailNotificationProvider` — a
development provider that only logs safely and captures messages
in-memory (the default everywhere `EMAIL_PROVIDER` is unset, including
local dev and CI), or `ResendEmailNotificationProvider` behind
`EMAIL_PROVIDER=resend` + a real `RESEND_API_KEY`/`EMAIL_FROM` (see
[security.md](./security.md#notification-reliability-phase-7-email-channel-removed-post-phase-7)). This
path is separate from, and was never routed through, the
outbox/preference system above — it calls the provider directly and
always alongside the raw link still shown in the admin UI, never gated
by a resident preference.

A notification is never allowed to affect whether a guard's entry/exit
confirmation succeeds — see "Notification reliability" in
[security.md](./security.md).

## Design philosophy

Security, reliability, simplicity, speed, auditability, privacy, and low
hardware requirements — in that priority order. The system must never treat
QR possession alone as proof of identity, must never trust client-supplied
tenant/organization context, and must default to collecting the minimum
personal data an organization's policy requires.

## Internationalization

The UI is architected for Spanish and English from the start, defaulting to
Spanish (`es-NI`). Nicaragua-specific defaults (timezone `America/Managua`,
`CEDULA` document type, WhatsApp-first sharing) are configuration, not
hard-coded assumptions — the platform must remain country-neutral at the
architecture level.

## MVP release criteria

The MVP is complete only when the full path below works end-to-end, is
covered by automated tests, passes CI, and deploys to staging behind a
controlled production-approval process:

1. Super admin creates an Organization.
2. Organization admin creates a gate, unit, resident, and guard.
3. Resident logs in and creates an invitation.
4. Resident shares the invitation URL.
5. Visitor opens the URL on a phone with no account and registers.
6. A secure QR pass is issued.
7. Guard logs in, scans the QR pass with a camera.
8. Server validates the pass and the guard sees an authorized result.
9. Guard confirms entry; the pass becomes unusable if single-use.
10. Resident sees the visitor entered; admin sees the access record; audit
    records exist for every step.
11. Re-scanning the same pass, or scanning an expired/revoked pass, is
    rejected.
12. Organization A can never read Organization B's data.

Steps 1–6 were implemented as of Phase 5. **Steps 7–11 (guard scanning,
server-side validation and entry confirmation, re-scan/expired/revoked
rejection) are implemented as of Phase 6.** Step 12 (tenant isolation)
has held since Phase 2 and continues to be verified for every new
surface, including the Phase 6 gate-security endpoints.

See [MASTER_SPEC](./MASTER_SPEC.md) for the founding, unabridged product
and engineering specification that originally drove this repository —
a historical document, not a live status source; see
[architecture.md](./architecture.md#current-status) for that.
