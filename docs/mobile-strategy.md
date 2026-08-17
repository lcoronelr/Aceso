# Mobile Strategy

Acceso is a PWA (Progressive Web App), not a native app, and every role's actual usage today is
almost entirely on a phone: a resident invites from their phone, a visitor opens a link on their
phone, a guard stands at a gate with a phone. This document evaluates whether that's the right
long-term shape — per role, not as a single yes/no — without deciding to build anything native.
**No native app is planned right now.** This is groundwork for that decision if it ever needs
revisiting, not a roadmap commitment.

## What "PWA" means for this app today

- Installable to a home screen (`apps/web/public/manifest.json`, `InstallAppButton.tsx`): one-tap
  on Android/Chrome via `beforeinstallprompt`; static "Compartir → Agregar a inicio" instructions on
  iOS Safari, which never fires that event.
- Runs fully in the phone's browser even when not installed — installation is a convenience
  (icon on the home screen, no address bar), not a requirement to use the app.
- Camera access (`CameraQrScanner.tsx`, via `qr-scanner`) and full installability both require a
  secure context: `https://` or `localhost`. This is a browser platform requirement, not something
  the app can opt out of — see `docs/local-phone-testing.md` for what that means for local testing,
  and `docs/deployment.md` for why staging/production are HTTPS-only by construction
  (`checkProductionSafety` in `packages/config/src/env.ts` refuses to boot otherwise).
- No offline support, no push notifications, no background sync. Not attempted — see
  `docs/threat-model.md`'s explicit exclusion of offline scanning.

## Per-role evaluation

### Resident

**PWA is the right fit, indefinitely.** A resident's entire interaction is a handful of times a
month: open the app, fill a short form, share a link, glance at a notification. No camera, no
background work, no hardware access beyond what a browser already provides. Nothing here benefits
from a native shell, and the friction of an app-store install for something used this
infrequently would likely reduce adoption, not improve it.

### Visitor

**PWA is the only sensible fit — arguably the only viable option at all.** A visitor is, by
definition, someone who does not already have a relationship with this platform. They open a link
someone texted or WhatsApp'd them, register once, and are done. Requiring an app-store install
before a first-time, one-off visitor can get through a gate would be actively hostile to the
product's purpose. This will never be native.

### Guard

**PWA is adequate today; the one real gap is camera reliability, which is solvable within the PWA
model.** The guard role is the most demanding: continuous camera use, a device that's shared or
dedicated to one gate, used for an entire shift. Two things a native app could theoretically do
better:

- **Camera performance/reliability.** `qr-scanner` runs a WASM/Worker-based decoder in-browser at
  up to 5 scans/second (`maxScansPerSecond` in `CameraQrScanner.tsx`) — adequate for a QR held
  steady a moment, but a native camera pipeline (e.g. AVFoundation/CameraX) would have lower
  latency and better low-light/motion handling. Whether this matters in practice is untested
  (no physical device testing has occurred — see `docs/device-testing.md`); it should be
  evaluated with real hardware at a real gate before treated as a real gap.
- **Kiosk/always-on posture.** A guard's phone/tablet staying on the scan screen indefinitely,
  surviving a screen-lock or an accidental swipe-away, is more naturally a native app's job (or a
  dedicated MDM-configured device in kiosk mode) than a browser tab's. This is a real, plausible
  gap, but it's an _operational_ one (device policy, not app capability) as much as a technical
  one — a dedicated tablet running the PWA "kiosk-style" via the OS's own guided-access mode
  (iOS) or a kiosk launcher (Android) addresses most of it without writing a native app.

Neither gap currently justifies native. If a pilot surfaces camera reliability as a genuine
blocker on real hardware, the next step is **Capacitor** (see below), not a full rewrite.

### Admin

**PWA is the right fit.** Admin work (managing units/residents/guards, reviewing settings/audit
logs) is desk-shaped even when done from a phone — no camera, no continuous use, occasional
sessions. No native capability would help here.

## If a gap is ever confirmed: the escalation path, in order

Not a decision to build any of these — an ordered list of what to reach for, and why, if a real
(not hypothetical) limitation shows up in pilot use, most likely from the guard role.

1. **PWA polish first.** Most plausible "the app feels slow/unreliable" reports have cheaper
   fixes inside the PWA model before reaching for a platform change: tuning `maxScansPerSecond`,
   the scan region calculator, `preferredCamera` fallback behavior, or simply testing on the
   actual target hardware (a $150 Android tablet behaves very differently from a recent iPhone).
2. **Capacitor** (wraps the existing Next.js/React web app in a thin native shell) — the
   pragmatic middle ground if a _specific_ native capability is needed (e.g. a true native camera
   pipeline, kiosk mode, push notifications) without a rewrite. The existing web codebase would
   still be the source of truth; Capacitor adds native plugin access around it. This is the
   correct next step, not React Native or a fully native app, precisely because the gap (if any)
   is narrow and role-specific (guard only) rather than "the whole app needs to be native."
3. **React Native / native (Swift+Kotlin)** — not indicated by anything seen so far. Would only
   make sense if the gap turned out to be broad (multiple roles, not just guard) or deep (e.g.
   genuine offline-first requirements, which are explicitly out of scope today). Nothing in this
   product's current shape points here.

## What would change this evaluation

- Real device testing (`docs/device-testing.md`) showing the camera scanner is measurably
  unreliable on representative guard hardware, not just untested.
- A pilot community explicitly requesting offline gate operation (currently out of scope by
  design — see `docs/threat-model.md`).
- A guard-specific requirement for push notifications (e.g. "notify guards of a policy change
  instantly") — web push exists but wasn't built for Phase 7/8's outbox notification model
  (in-app + email only, see `docs/architecture.md`).

None of these have occurred yet. This document should be revisited if any of them do.
