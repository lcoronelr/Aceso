# Browser E2E (Playwright)

A critical-path browser suite, not a full UI regression suite:

| Spec                                               | Covers                                                                                                |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| [invitations.spec.ts](./invitations.spec.ts)       | resident invites → visitor registers → guard confirms entry → resident/admin see it; revoke; settings |
| [gaps.spec.ts](./gaps.spec.ts)                     | blocked visitor denied at the gate, vehicles visible to admin, recurring schedule display             |
| [onboarding.spec.ts](./onboarding.spec.ts)         | platform superadmin onboards administrators; resend/revoke invitations                                |
| [password-reset.spec.ts](./password-reset.spec.ts) | forgot password → single-use link → other sessions signed out → new password works                    |
| [usability.spec.ts](./usability.spec.ts)           | error/recovery states with mocked API responses (no server data needed)                               |

Projects: `chromium` (desktop), `mobile-android` (Pixel 7, Chromium) and
`mobile-ios` (iPhone 14, WebKit).

## One-command run (isolated, production builds)

```bash
pnpm verify:e2e                          # all three projects
pnpm verify:e2e --project=mobile-ios     # extra arguments go to Playwright
E2E_SKIP_BUILD=1 pnpm verify:e2e ...     # reuse the previous build
```

[`scripts/verify-e2e.sh`](../../scripts/verify-e2e.sh):

1. Refuses to run unless `E2E_DATABASE_URL` names a database ending in
   `_e2e` (default `postgresql://acceso:acceso_local_dev@localhost:5432/acceso_e2e`)
   distinct from `DATABASE_URL`/`TEST_DATABASE_URL`, then drops and
   recreates it. Your dev database is never touched.
2. Starts a private, non-persistent `redis-server` on port 6391 (or uses
   `E2E_REDIS_URL`), so dev Redis is never read or flushed.
3. Builds production artifacts, migrates, seeds the demo data plus one
   independent fixture community per project
   (`packages/database/prisma/e2e-fixtures.ts`).
4. Starts the compiled API (`:4100`) and the standalone web server
   (`:3100`), waits for `/health/ready`, runs Playwright, then stops
   everything. Server logs land in `e2e-logs/`, traces in `test-results/`.

Prerequisites: Node 22 + pnpm, a Postgres server whose user can create
databases, `psql`, `redis-server` (or `E2E_REDIS_URL`), and the browsers:
`pnpm exec playwright install chromium webkit`.

CI (`.github/workflows/ci.yml`, `e2e` job) runs the same script once per
project on fresh service containers.

## Fixture independence

Each project logs in as its own accounts (`admin.<project>@e2e.acceso.test`,
`resident.…`, `guard.…`, `recovery.…`; see [fixtures.ts](./fixtures.ts)) in
its own community, with its own registered visitor and pass. Projects
never share settings, blocklist state, or rate-limit buckets. The platform
superadmin is shared, but every onboarding run creates uniquely named
communities.

Error/recovery mocks in `usability.spec.ts` switch on explicit state the
test flips (`dashboardHealthy = false` before clicking refresh), never on
request counts: dev-mode React and polling can issue extra initial
requests, which is what made two of these tests fail against `next dev`.

## History: why runs used to fail

Every full page load calls `/auth/refresh`. The API used to allow 30
refreshes per 5 minutes per IP, so a full run (85 refresh calls, 34 of
them logged-out page loads) hit HTTP 429 and was silently logged out
part-way through — reproduced as 12 failures across the three projects.
The limits are now per session, with separate per-IP limits for invalid
tokens (docs/security.md "Refresh rate limiting"), so the suite needs no
file-group splitting or waiting between runs.

## Running against an existing dev server

`pnpm test:e2e` (or `E2E_BASE_URL=http://localhost:3000 pnpm test:e2e`)
targets whatever is already running. Only `usability.spec.ts` is safe
there without the e2e fixtures; the other specs need
`db:seed:e2e`, which refuses to run outside an `_e2e` database.

## What still needs a physical device

Emulated projects cover layout, touch-size viewports, WebKit rendering,
keyboard and focus. They do not cover: real camera QR scanning
(`getUserMedia` on a real phone over HTTPS), iOS Safari's own cookie and
PWA install behavior on a real deployment, on-screen keyboard overlap,
screen readers, and gate lighting/glare. See docs/device-testing.md.
