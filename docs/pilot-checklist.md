# Pilot checklist

Everything to work through before and during a community's first supervised, paid use of
Acceso on the existing **Railway** deployment. This is an operational checklist, not a code
gate.

**How to use it:** tick an item only after a person has done it against the real deployment
(or real device) and can say when and how. Code being written, tests passing locally, or an
implementer's summary is not evidence for these items. Every box below is open as of the
review-fixes branch; where something was verified only locally, the item says so.

## Deployment (Railway)

- [ ] Migrations applied to the Railway database **before** deploying code that needs them
      (`pnpm --filter @acceso/database db:migrate`; see docs/operations.md "Migrations").
      Pending on this branch: `20261105000000_add_password_reset_tokens`,
      `20261106000000_add_whatsapp_notifications`,
      `20261107000000_bind_whatsapp_consent_and_outcomes`.
- [ ] API service variable `CLIENT_IP_HEADER=x-real-ip` set, then verified: two logins from two
      different networks show two different real IPs in `/admin/audit` (docs/deployment.md
      "Client IP behind a proxy"). Without this, every user shares one rate-limit bucket.
- [ ] `NODE_ENV=production` on API and web; boot validation rejects weak secrets and non-HTTPS
      `APP_URL`/`API_URL` (confirm by reading the deploy logs once).
- [ ] Railway **Wait for CI** enabled on the API and web services (docs/deployment.md).
- [ ] Railway healthcheck path `/health/ready` on the API service, `/login` on the web service
      (`/` is now a redirect, which Railway does not count as healthy).
- [ ] `ADDITIONAL_CORS_ORIGINS` set only if a second web origin genuinely exists — never a
      wildcard.
- [ ] GitHub Actions run green on the exact commit being deployed (quality, security, all three
      browser projects, Docker build). Docker builds have not been run locally (no Docker).

## Monitoring

- [ ] An external uptime check polls `/health/ready` and alerts a named person.
- [ ] Someone has looked at Railway's logs for the signals in docs/operations.md "Monitoring
      signals" and knows where to search. Nothing here is automated by the app.

## Backup / restore

- [ ] Railway Postgres scheduled backups enabled (daily + weekly) and their retention confirmed
      in the dashboard.
- [ ] Point-in-time recovery enabled before go-live, if the plan includes it.
- [ ] **A Railway backup actually restored** into a separate environment or service, and the
      data checked. Not done yet.
- [ ] Off-platform dump: `pnpm verify:restore` run against the Railway database, dump kept
      encrypted. **Status:** the script has been verified only against an isolated local
      database (all tables' row counts matched); it has never been run against Railway.

## Security

- [ ] `pnpm audit --audit-level=high` and gitleaks clean on the exact commit being deployed.
- [ ] No credential committed (spot-check `git log -p` on the deploy branch).
- [ ] Security headers checked in a real browser against the deployed URL (CSP without
      `unsafe-eval`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`).
- [ ] Refresh cookie confirmed `Secure` on the deployed site.
- [ ] Rate limiting confirmed on the deployed API: 11 failed logins for one email within 5
      minutes return `AUTH_RATE_LIMITED`, while a different person on another network can still
      sign in.
- [ ] Pilot accounts created with real credentials; no seeded `DevPassword123!` account exists
      on the deployment (docs/demo.md).

## Email

- [ ] Account activation email received from the deployed domain (Resend, verified sending
      domain).
- [ ] Password reset tested end to end on the deployment: request, receive the email, set a new
      password, confirm other devices were signed out. **Status:** verified only with the
      development email provider locally; no real reset email has been sent.

## WhatsApp arrival notices

- [ ] Decide whether the pilot uses WhatsApp at all. **Status:** implemented and tested against a
      fake provider only; **disabled** (no `WHATSAPP_*` variables) and **never verified with Meta**.
- [ ] If yes: resident terms updated by counsel, Meta account and approved template ready, and the
      real end-to-end test in docs/whatsapp-setup.md done. Even then, `ACCEPTED` means Meta
      accepted the message, not that it was delivered; there is no delivery confirmation
      (status webhooks are not implemented) and no exactly-once guarantee (`UNKNOWN` outcomes are
      not resent and need a human look).

## Device testing — mark honestly

- [ ] **iPhone Safari, real device, at the real gate:** camera permission prompt, scan a real QR,
      identity check, confirm entry. **Not verified on a physical device** (browser tests use
      manual code entry; camera hardware is not emulated).
- [ ] **Android Chrome, real device:** same as above. **Not verified.**
- [ ] Camera permission denied: the "no camera" state appears and both "Ingresar código
      manualmente" and "Buscar sin QR" still work.
- [ ] Gate lighting/glare: scanning works in the gate's actual day and night conditions.
- [ ] "Add to Home Screen" (iOS) and "Install app" (Android) produce a working standalone app.
- [ ] Poor connection: throttled or weak signal shows "Confirmación pendiente" / a clear error,
      never a stuck screen, and retrying gives the same result.
- [ ] Single-use pass scanned twice reports "used"; an expired pass reports expired; a revoked
      pass reports revoked.
- [ ] Guard session idle past token expiry requires signing in again.
- [ ] Resident and admin portals at tablet width.

## Data / privacy

- [ ] Privacy notice and terms reviewed by Nicaraguan counsel before real visitor data is
      collected; this codebase makes no legal-compliance claim (docs/security.md).
- [ ] Retention periods decided by the pilot community, not left at defaults.
- [ ] Required visitor fields (document, date of birth, phone) chosen in `/admin/settings`.
- [ ] Identity-check requirement decided with the guard staff. Note: entries through "Buscar sin
      QR" always require a document match, whatever this setting says.

## Admin onboarding and training

- [ ] The setup checklist on `/admin` reaches "ready" from real data (contact details, gates,
      homes, activated residents, assigned guards).
- [ ] Bulk import practiced with the pilot's real CSV in **preview** first; activation emails sent
      only when intended; a re-import shows "unchanged" for completed rows.
- [ ] Walked through `/admin/settings`, `/admin/access` (entry log and "entered today"; there is
      no exit tracking), `/admin/audit`, and the meaning of "sin QR (búsqueda manual)" entries.
- [ ] Policy changes understood as forward-only (docs/security.md "Policy change safety").

## Guard training (entry-only workflow)

- [ ] At the actual gate: scan → check the eligibility shown → identity check when required →
      **Confirmar entrada**. Scanning alone never admits anyone.
- [ ] Rechazar (explicit denial) and "No coincide / No presentó documento" practiced.
- [ ] "Confirmación pendiente": retry with "Comprobar resultado"; never admit on a pending result.
- [ ] No QR: "Buscar sin QR" by home + visitor name, compare the document, then confirm. If no
      pass appears, the visitor cannot enter through the app: the resident must invite them.
- [ ] Internet outage: the printed procedure in docs/operations.md "Gate internet outage" (call
      the resident, paper log, never admit on the last screen).

## Resident onboarding

- [ ] Residents can create a normal visit for today, share the link, and find active passes and
      recent arrivals on their home screen.
- [ ] Residents know notices are in-app (`/resident/notifications`); WhatsApp shows "not
      available yet" unless it was enabled above.
- [ ] Residents know "¿Olvidaste tu contraseña?" exists.

## Support, incidents, rollback

- [ ] A named person is reachable by the admin and guards for the first 1–2 weeks.
- [ ] The admin knows who to call for a lost guard device, a leaked QR, a compromised account, a
      database or Redis outage, or an internet outage at the gate (docs/security.md "Incident
      response basics", docs/operations.md).
- [ ] Rollback rehearsed once: Railway → Deployments → previous deployment → Rollback, for both
      services; migrations are additive and stay in place (docs/operations.md "Rollback"). If
      WhatsApp was ever enabled, follow "Rolling back past the WhatsApp outcome migration"
      first; never make WhatsApp rows `FAILED`/`PENDING` with attempts left.
