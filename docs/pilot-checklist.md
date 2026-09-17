# Pilot Checklist

Everything to work through before and during a real condominium's first live use of Acceso.
This is an operational checklist, not a code gate — some items are explicitly "not yet done" and
say so, rather than being silently skipped.

## Infrastructure

- [ ] Staging environment deployed and reachable over HTTPS (see docs/deployment.md).
- [ ] Production environment provisioned, isolated database/Redis from staging (never shared —
      see MASTER_SPEC.md "Environments").
- [ ] `NODE_ENV=production` on both API and web; env validation confirmed to reject weak
      `SESSION_SECRET`/`IDENTITY_HASH_SECRET` and non-HTTPS `APP_URL`/`API_URL` (see
      `packages/config/src/env.ts`).
- [ ] `ADDITIONAL_CORS_ORIGINS` set only if a second web origin genuinely exists (e.g. a staging
      preview domain) — never a wildcard.
- [ ] Health/readiness probes wired into the host/orchestrator (`GET /health`,
      `GET /health/ready`).
- [ ] Structured JSON logs shipped somewhere queryable (see docs/security.md "Structured
      logging") — even just `docker logs` retained centrally is enough for a first pilot.
- [ ] Database backup schedule confirmed running (see docs/deployment.md "Backup and restore") —
      **not automated by this application**; this is an infrastructure/ops responsibility.
- [ ] A recent backup has actually been restored once, successfully, by a human, before go-live.

## Security

- [ ] `pnpm audit --audit-level=high` clean on the exact commit being deployed.
- [ ] `gitleaks` (or equivalent) secret scan clean on the exact commit being deployed.
- [ ] No `.env` file, credential, or API key committed to the repository (spot-check
      `git log -p` for the deploy branch, not just the working tree).
- [ ] Security headers verified in a real browser against the deployed staging URL (CSP,
      `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` — see docs/security.md
      "Security headers").
- [ ] Refresh-token cookie confirmed `Secure` in the deployed environment (only guaranteed once
      `NODE_ENV=production` on real HTTPS — see docs/security.md "Cookies").
- [ ] Rate limiting confirmed functioning against the deployed API (attempt >10 logins in 5
      minutes from one IP+email, confirm `AUTH_RATE_LIMITED`).
- [ ] Guard, resident, and admin accounts for the pilot organization created with real (not demo)
      credentials — the seeded `DevPassword123!` accounts must never exist outside a developer's
      own machine (see docs/demo.md).

## Device testing — **mark honestly, do not claim what wasn't tested**

- [ ] **iPhone Safari, real device**: camera permission prompt, scan a real printed/on-screen QR,
      confirm entry, confirm exit. Status as of this Phase 7 report: **NOT VERIFIED ON PHYSICAL
      DEVICE** — only verified via desktop browser and Playwright with manual token entry (camera
      hardware is not emulated in either). This is a pilot blocker, not a code blocker; the
      scanner lifecycle itself (permission-denied, no-camera, retry, cleanup-on-unmount,
      debounce) has been code-reviewed and hardened — see docs/security.md "Scanner hardening."
- [ ] **Android Chrome, real device**: same checklist as iPhone above. Status: **NOT VERIFIED ON
      PHYSICAL DEVICE.**
- [ ] **iPad/tablet**: resident and admin portals at tablet width.
- [ ] **"Add to Home Screen" on iOS**: confirm the install instructions modal
      (`InstallAppButton`) produces a working standalone-mode icon.
- [ ] **"Install app" on Android Chrome**: confirm the native `beforeinstallprompt` flow actually
      installs and launches standalone.
- [ ] **Poor Wi-Fi test**: throttle to slow 3G in devtools (or a real weak signal) and confirm the
      guard portal shows a clear error rather than hanging silently on a scan/confirm.
- [ ] **Camera permission denied test**: deny camera access when prompted, confirm the "no
      camera access" state and manual-entry fallback both work.
- [ ] **Duplicate scan test**: scan the same `SINGLE_USE` pass twice in a row as a guard, confirm
      the second attempt reports USED, not a false success.
- [ ] **Expired QR test**: let a pass's `validUntil` pass, confirm scan reports expired.
- [ ] **Revoked QR test**: have the resident revoke a pass, confirm scan reports revoked.
- [ ] **Guard session expiration test**: leave a guard session idle past token expiry, confirm
      re-authentication is required (not a silent failure or stuck screen).

## Data / privacy

- [ ] Privacy notice reviewed by local (Nicaragua) legal counsel before real visitor data is
      collected — **this codebase makes no legal-compliance claim**; see docs/security.md
      "Privacy and retention" and docs/threat-model.md.
- [ ] Retention periods for visitor identity / AccessEvent history decided as an explicit product
      decision by the pilot organization, not left as an unstated default.
- [ ] Confirmed which OrganizationPolicy visitor-data fields the pilot organization actually
      wants to require (document, date of birth, phone) — default is minimal collection; every
      additional field is an explicit opt-in via `/admin/settings`.
- [ ] Identity-check requirement (`requireGateIdentityCheck`) discussed with the pilot's guard
      staff — decide once, don't leave it flapping.

## Admin training

- [ ] Walk the pilot admin through `/admin/settings` (all five tabs) live, not just this
      document.
- [ ] Walk through creating units, residents, guards, gates.
- [ ] Walk through `/admin/access` (log + current visitors) and `/admin/audit`.
- [ ] Confirm the admin understands: policy changes are forward-only (never retroactive — see
      docs/security.md "Policy change safety").

## Guard training

- [ ] Physically demonstrate a scan → identity check → confirm entry → confirm exit cycle at the
      actual gate the pilot will use.
- [ ] Confirm the guard understands RECHAZAR (explicit denial) exists and when to use it.
- [ ] Confirm the guard understands "Actualmente dentro" and how it differs from the full admin
      log (guards see a lightweight live list, not the full historical/audit view).
- [ ] Confirm the guard knows the manual-entry fallback exists and is not embarrassed to use it.

## Resident onboarding

- [ ] Confirm residents know how to create an invitation and share it (link, WhatsApp share
      button).
- [ ] Confirm residents know where notifications and preferences live
      (`/resident/notifications`) — in-app only for now; WhatsApp is the planned channel for
      everyday notifications but isn't implemented yet (email was retired as a notification
      channel entirely — see docs/product.md "Notifications").

## Backup / restore

- [ ] Documented, tested restore procedure exists (see docs/deployment.md) — not just "backups
      run," but a human has restored one into a scratch database and confirmed the data is
      intact.

## Support contact

- [ ] A named person (not a generic inbox that nobody watches during the pilot week) is
      reachable by the pilot organization's admin and guards for the first 1–2 weeks.

## Incident procedure

- [ ] The pilot admin has read docs/security.md "Incident response basics" and knows who to call
      for: a lost guard device, a suspected leaked QR, a compromised resident account, a database
      or Redis outage, an internet outage at the gate.

## Rollback procedure

- [ ] Confirmed how to redeploy the previous known-good image if the pilot deployment breaks
      (see docs/deployment.md "Rollback").
