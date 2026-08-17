# Real-Device Testing

Status of testing on actual phone hardware, and exact steps to run it yourself. This environment
has no physical iPhone or Android device — every row below is honestly marked **NOT TESTED**, not
inferred as passing from browser-emulation testing (Playwright's mobile viewport/UA projects, see
`tests/e2e/README.md`, exercise layout and interaction logic — they do not run on real iOS Safari
or Android Chrome, and cannot verify camera behavior, PWA install behavior, or real-device
performance). Nothing in this document should be read as a PASS until someone runs it on the
listed hardware and updates the status.

## Legend

`NOT TESTED` — no physical device has run this. `PASS` / `FAIL` / `PARTIAL` — only ever set after
someone actually ran it on real hardware, with the device/OS/browser version noted.

## What to test and how

### 1. iPhone Safari (not installed, browser tab)

**Status: NOT TESTED**

1. Get the app reachable from the phone — either `docs/local-phone-testing.md` (same Wi-Fi, plain
   HTTP, camera/install won't fully work) or a real HTTPS staging URL once one exists
   (`docs/deployment.md`).
2. Open the URL in Safari. Log in with a `docs/demo.md` seed account.
3. Check: layout at actual device width (no horizontal scroll, no clipped buttons), the login
   form (password show/hide, keyboard type for the email field), navigation between
   admin/resident tabs if applicable to the account.
4. As the guard account, open `/security` and grant camera permission when prompted. Confirm: the
   camera preview appears, `qr-scanner`'s scan-region overlay renders, and scanning a real printed
   or on-screen (second device) QR pass triggers the AUTORIZADO screen. This step **requires
   HTTPS** — it will not work over the plain-HTTP LAN setup.
5. Note anything Safari-specific: viewport units behaving differently, `100vh` including/excluding
   the address bar, input zoom-on-focus (Safari zooms the page if a text input's font-size is
   under 16px — check login/registration form inputs specifically).

### 2. iPhone, installed as a PWA ("Add to Home Screen")

**Status: NOT TESTED**

1. In Safari, tap Compartir (Share) → "Agregar a pantalla de inicio" (the `InstallAppButton.tsx`
   modal shows this exact instruction, since iOS Safari never fires `beforeinstallprompt`).
2. Launch the app from the home-screen icon (not Safari). Confirm: it opens in standalone mode
   (no Safari address bar/tab chrome — `display: "standalone"` in `manifest.json`), the icon shown
   is the real Acceso mark (not a blank square — see `apps/web/public/icons/`), the status bar
   style looks intentional (`black-translucent` is set in `apps/web/src/app/layout.tsx`).
3. Repeat the login and camera-scan checks from section 1 inside the installed app specifically —
   standalone-mode webviews occasionally differ from the regular Safari tab (e.g. some Web APIs,
   cookie/storage partitioning).
4. Check what happens on a session expiry / logout inside the installed app — does it recover
   gracefully back to `/login`, or get stuck.

### 3. Android Chrome (not installed, browser tab)

**Status: NOT TESTED**

Same checks as section 1, on Android Chrome. Additionally: Chrome/Android should offer a native
one-tap "Install app" prompt (`beforeinstallprompt`, captured by `InstallAppButton.tsx`) rather
than manual instructions — confirm that banner/button actually appears and works, since this is
the one path that's meaningfully different in code from the iOS fallback.

### 4. Android, installed as a PWA

**Status: NOT TESTED**

1. Tap the one-tap install prompt (or Chrome's menu → "Install app" if the automatic prompt
   didn't fire — timing/eligibility for `beforeinstallprompt` varies).
2. Same checks as section 2: standalone mode, icon, status bar, login, camera scan, session
   expiry.
3. Android-specific: check the app appears correctly in the OS's recent-apps switcher (not just as
   "Chrome"), and that backgrounding/foregrounding the app (switching to another app and back)
   doesn't lose scanner state unexpectedly.

## Known, already-understood limitations (not bugs to re-report)

- Camera access and full PWA installability require HTTPS. Testing over `docs/local-phone-testing.md`'s
  plain-HTTP LAN setup will legitimately fail the camera-scan step in every section above — that's
  expected, not something to file as a device-testing failure. Use a real staging HTTPS URL or an
  `ngrok` tunnel (documented in that same file) to test camera specifically.
- No offline support exists (see `docs/mobile-strategy.md`) — testing in airplane mode is not
  expected to work and isn't a target for this pass.

## After testing

Update the status lines above with `PASS`/`FAIL`/`PARTIAL`, the exact device/OS/browser version,
and the date. If something fails, file it the same way as any other bug — this document is a
checklist, not a place to leave open questions unresolved.
