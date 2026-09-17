# Developer progress

Versioned review materials for working across devices, kept separate from application code and excluded from Docker build contexts.

## Guides

- [End-to-end testing guide](Acceso-End-to-End-Testing-Guide.pdf) — local setup, onboarding, visitor access, rejection checks, and browser-test commands.
- [Existing walkthrough PDF](accesso.pdf).

## Screenshots

Captured on September 17, 2026 using the demo environment. These are historical snapshots; some screens may differ from the current app (including notification settings).

- 01-login.png — Login screen (shared by resident/admin/guard/superadmin)
- 02-resident-home.png — Resident home dashboard
- 03-resident-new-invitation.png — New-invitation form, default SINGLE_USE type
- 04-resident-recurring-form-filled.png — Recurring invitation form filled: Mon/Wed/Fri 7am-4pm, max 40 visits
- 05-resident-invitation-created.png — Created recurring invitation — share link + schedule shown on the card
- 06-resident-invitations-list.png — Resident's invitations list
- 07-resident-vehicles.png — Resident registers their own vehicle plate
- 08-resident-notifications.png — Resident's notifications inbox
- 09-public-invitation-link.png — Public invitation link a visitor opens — shows schedule, asks to register
- 10-public-qr-pass.png — Visitor QR pass page shown right after registration
- 11-guard-scanner.png — Guard scanner home screen
- 12-guard-scan-authorized.png — Guard scans a freshly-registered pass — AUTHORIZED result with visitor/destination detail
- 13-guard-entry-confirmed.png — Guard completes the identity check and confirms entry
- 14-guard-entry-history.png — Guard's own entry log (today / history tabs)
- 15-admin-dashboard.png — Admin dashboard — entries/denied/active-invitations/visitors-inside stat cards
- 16-admin-units.png — Admin units ("Viviendas") list
- 17-admin-residents.png — Admin residents list
- 18-admin-guards.png — Admin security-guard assignments list
- 19-admin-access-log.png — Admin access log — entries/denials history
- 20-admin-visitors-list.png — Admin visitor directory (blocklist feature's list view)
- 21-admin-visitor-detail.png — Visitor detail page with Bloquear/Desbloquear button
- 22-admin-vehicles.png — Admin vehicle registry — auto-recognized + manually registered plates
- 23-admin-audit-log.png — Admin audit log — every sensitive action taken in the org
- 24-admin-settings-general.png — Admin settings — General tab
- 25-admin-settings-invitations.png — Admin settings — Invitations policy tab, incl. recurring-access controls
- 26-admin-settings-visitors.png — Admin settings — Visitor registration policy tab
- 27-admin-settings-security.png — Admin settings — Gate security policy tab
- 28-platform-org-list.png — Platform super-admin: cross-organization board
- 29-platform-org-detail.png — Platform org detail: dashboard + community-administrators panel
- 30-platform-invite-admin-dialog.png — Invite-administrator dialog — NEW vs EXISTING account mode
