# Try the app in ten minutes

Complete [local setup](local-setup.md), run `pnpm dev`, and open <http://localhost:3000>.
Read the generated credentials from `.local/demo-credentials.json`; there is no fixed
password in this guide. Use synthetic names and data throughout.

1. Sign in as `admin@demo.acceso.local`. Explore the demo community, Home 101, Main entrance,
   people, policies, and activity. Change optional registration fields in settings if desired.
2. In a separate browser profile, sign in as `resident@demo.acceso.local`. Create an
   invitation for Home 101 with a validity window that includes now, then copy its link.
3. Open the link without signing in. Register a fictional visitor and obtain the QR pass.
4. In another profile sign in as `guard@demo.acceso.local`. Scan the QR using a supported
   camera or enter the pass token manually. A scan shows the decision but does not admit.
5. Complete any required identity check and confirm entry. Check the entry log, the resident's
   invitation, in-app notification, and the administrator's access history.
6. Revoke a pass or try a consumed single-use pass; confirm the guard sees a denial.
7. Sign in as `superadmin@acceso.local` to create another community and invite its admin.
   Share the activation link locally or read its message from the private manual outbox.
8. Try account recovery with a demo account. Open the private outbox message locally and
   use the reset link; existing sessions should be invalidated after completion.

See [phone testing](local-phone-testing.md) for camera requirements. This is a local demo,
not a public anonymous sandbox. Never expose the generated credentials or outbox.
