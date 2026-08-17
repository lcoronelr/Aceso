# Demo Guide

A scripted, end-to-end walkthrough of Acceso for a live demonstration — resident invites a
visitor, the visitor registers and gets a QR pass, a guard scans and admits them, and both the
resident and the admin see the result. Uses the deterministic seed data from
`pnpm db:seed` (see "Demo credentials" below); never real personal information.

Total time: ~8–10 minutes at a comfortable pace.

## Before you start

```bash
docker compose up -d        # Postgres, Redis, MinIO
pnpm install
pnpm db:migrate
pnpm db:seed
pnpm dev                    # starts apps/web (http://localhost:3000) and apps/api (http://localhost:4000)
```

Open two browser windows (or one regular + one private/incognito) so you can be logged in as two
people at once — e.g. resident in one, guard in the other.

**Demoing on a real phone** (e.g. showing the visitor/guard experience on actual hardware, not
just a resized browser window): see [local-phone-testing.md](./local-phone-testing.md) for pointing
the app at your Mac's LAN IP so a phone on the same Wi-Fi can reach it. Camera scanning
specifically still needs a real HTTPS origin (a tunnel or staging deploy — same doc, "Camera
testing without a staging deploy") since plain LAN HTTP doesn't qualify as a secure context.

## Demo credentials (local development only)

Seeded by `pnpm db:seed`, password `DevPassword123!` for all four accounts. Never used outside a
developer's own machine — staging/production have no seed step (see docs/deployment.md).

| Role                               | Email                        |
| ---------------------------------- | ---------------------------- |
| Platform super admin               | `superadmin@acceso.local`    |
| Organization admin                 | `admin@demo.acceso.local`    |
| Resident (Casa 34)                 | `resident@demo.acceso.local` |
| Security guard (Entrada Principal) | `guard@demo.acceso.local`    |

Organization: **Residencial Demo Managua** — units Casa 12 / Casa 34 / Casa 71, gates Entrada
Principal / Entrada de Servicio.

## Script

1. **Admin overview.** Log in as `admin@demo.acceso.local` → `/admin`. Point out the operational
   dashboard (units, residents, guards, active invitations, visitors currently inside, entries/
   denials today) and the left nav (Viviendas, Residentes, Seguridad, Entradas, Historial de
   acceso, Auditoría, Configuración).
2. **Show org settings.** `/admin/settings` — General/Invitaciones/Visitantes/Seguridad tabs.
   Point out the identity-check requirement toggle under Seguridad; mention policy changes only
   affect future invitations/registrations, never already-issued passes.
3. **Resident creates an invitation.** Log in as `resident@demo.acceso.local` (second window) →
   "Invitar visitante." Fill visitor name, pick "Uso único" or "Día completo," set a validity
   window that includes right now. Create it.
4. **Share the link.** Copy the visitor URL from the invitation-detail screen (or use "Compartir
   por WhatsApp" — a real wa.me share link, not automated sending).
5. **Visitor registers.** Open the link in a third, unauthenticated context (or the same browser
   in a new tab — no login required). Fill name, document type/number, accept the consent
   checkbox, submit. A QR pass appears immediately.
6. **Guard scans and confirms entry.** Log in as `guard@demo.acceso.local` → `/security`. If
   asked, select "Entrada Principal." Point the camera at the QR (or tap "Ingresar código
   manualmente" and paste the pass token from the visitor's pass-page URL — the part after
   `/p/`). Show the AUTORIZADO screen: visitor name, destination, pass type, validity, masked
   document ("Documento registrado por el visitante" — never "Verified"). Tap "DOCUMENTO
   COINCIDE," then "CONFIRMAR ENTRADA." Show "ENTRADA REGISTRADA."
7. **Resident sees the entry + notification.** Switch to the resident window, open the
   invitation — the entry timestamp is now visible. Open "Notificaciones" — the in-app
   notification for the entry is there (mark it read to show that flow).
8. **Admin sees the visitor inside.** Switch to the admin window, `/admin` or `/admin/access` —
   the visitor now appears under "Visitantes actualmente dentro" with unit, gate, pass type, and
   entry time.
9. **Guard records the exit.** Back in the guard window, tap "ESCANEAR SIGUIENTE," switch to
   "Salida," scan/enter the same code again. Show "SALIDA REGISTRADA."
10. **Resident sees the exit; admin sees it leave "currently inside."** Reload both windows to
    confirm.
11. **(Optional) Admin access log + audit.** `/admin/access` for the full paginated event log
    with filters; `/admin/audit` for the security-relevant change trail (the settings/policy
    edits from step 2 will be there, along with entry/exit/provisioning events).

## What NOT to demo (out of scope, intentionally)

- Automatic gate hardware opening — there is none; a guard always makes the final call.
- Facial recognition / license-plate recognition — not implemented.
- Offline scanning — the guard portal requires connectivity; see docs/security.md "Offline /
  degraded mode" for why and what happens instead.
- Real email/WhatsApp delivery — the dev email provider only logs safely; WhatsApp sending is
  architecture-only (see docs/product.md "Notifications").

## If something goes wrong mid-demo

- **Rate limited on login:** the demo accounts share a 10-attempts/5-minute login limit per
  IP+email — wait, or `redis-cli --scan --pattern "ratelimit:*" | xargs redis-cli DEL` in dev.
- **"CÓDIGO INVÁLIDO" on a real pass:** you likely pasted the invitation URL instead of the pass
  URL — the pass token is in the `/p/{token}` link on the visitor's confirmation screen, not the
  `/i/{token}` invitation link.
- **Camera won't open:** demo over HTTP on a non-localhost origin — camera access requires HTTPS
  or `localhost`; use "Ingresar código manualmente" instead (see docs/deployment.md "HTTPS
  requirement").
