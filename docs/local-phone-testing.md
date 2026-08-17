# Testing on a Real Phone Over the Local Network

How to open the locally-running dev app on your own iPhone/Android instead of just a desktop
browser — useful for checking real mobile layout, tap targets, and (with the HTTPS caveat below)
the camera QR scanner. This is still your Mac's dev server; nothing is deployed anywhere.

## What this does and doesn't unlock

| Capability                                 | Works over plain LAN HTTP? |
| ------------------------------------------ | -------------------------- |
| Viewing pages, layout, navigation          | Yes                        |
| Logging in, creating invitations, etc.     | Yes                        |
| Installing as a PWA ("Add to Home Screen") | Partial — see below        |
| Camera QR scanning                         | **No — needs HTTPS**       |

Browsers only grant camera access (`getUserMedia`) and full PWA installability on a "secure
context": `https://` or `http://localhost`. Your phone loading the Mac's LAN IP over plain HTTP is
neither, so `/security`'s camera scanner will show a permission/support error on a phone by design
— that's expected, not a bug. The "Ingresar código manualmente" fallback still works. To test the
camera for real you need an actual HTTPS origin — a tunnel (e.g. `ngrok http 3000` pointed at the
Mac, sharing your Mac's session over the internet) or a real staging deployment (see
`docs/deployment.md`). Neither is required for a UI/layout walkthrough on a phone.

## 1. Find your Mac's LAN IP

```bash
ipconfig getifaddr en0   # Wi-Fi on most Macs; try en1 if this is empty
```

Your phone and Mac must be on the **same Wi-Fi network** (not a guest network that isolates
clients from each other — some routers/guest SSIDs block device-to-device traffic entirely, which
looks identical to a firewall problem from the phone's side).

## 2. Point the app at that IP instead of `localhost`

The web app's browser bundle needs to know the API's address at compile time — `localhost:4000`
baked into the JS means "the phone itself," which has nothing listening there. In the repo root
`.env`, set:

```bash
APP_URL=http://<mac-lan-ip>:3000
API_URL=http://<mac-lan-ip>:4000
NEXT_PUBLIC_API_URL=http://<mac-lan-ip>:4000
ADDITIONAL_CORS_ORIGINS=http://localhost:3000   # keeps desktop testing working too
```

Then restart both dev servers so they pick up the new values (Next.js/Nest read env at process
start, not per-request):

```bash
pnpm --filter @acceso/api dev
pnpm --filter @acceso/web dev
```

`next.config.ts` also allowlists `APP_URL`'s hostname for `next dev`'s own dev-bundler requests
(Next.js blocks cross-origin requests to its internal assets by default — a DNS-rebinding
protection — unless the requesting host is explicitly allowed). This is already wired to read from
`APP_URL`, so no separate step is needed once the env var above is set.

## 3. Open it on the phone

`http://<mac-lan-ip>:3000/login` in Safari (iPhone) or Chrome (Android). Log in with any of the
`docs/demo.md` seed accounts.

## 4. Undo when done

Revert the four env values back to `localhost`, restart both dev servers. Leaving `APP_URL` set to
your LAN IP is harmless on the same machine/network but has no benefit once you're done testing
from a phone.

## Camera testing without a staging deploy: ngrok

If you specifically need to test the camera scanner from a phone before staging exists:

```bash
ngrok http 3000
```

This gives a real `https://*.ngrok-free.app` URL tunneled to your Mac's port 3000. You'd also need
to tunnel the API (`ngrok http 4000` in a second terminal, or a paid ngrok plan's multi-tunnel
config) and point `NEXT_PUBLIC_API_URL`/`ADDITIONAL_CORS_ORIGINS` at the API tunnel's HTTPS URL,
same restart-required pattern as above. Not required for Phase 8 — noted here as the fastest path
to a real camera test if you want one before staging is live.

See `docs/device-testing.md` for the actual test checklist to run once you're on the phone, and
`docs/mobile-strategy.md` for why this app is PWA-only rather than a native app right now.
