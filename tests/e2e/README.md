# Frontend E2E (Playwright)

A small, critical-path browser suite — not a full UI regression suite.
Four spec files: resident invitation create/view/revoke
([invitations.spec.ts](./invitations.spec.ts), which also covers visitor
registration, guard scan/entry, and admin settings), platform-superadmin
onboarding ([onboarding.spec.ts](./onboarding.spec.ts)), assorted
resilience/UX edge cases ([usability.spec.ts](./usability.spec.ts)), and
the visitor blocklist / vehicle tracking / recurring-access features
([gaps.spec.ts](./gaps.spec.ts)). Replayed against three projects
(desktop Chrome, an iPhone-shaped WebKit project, an Android-shaped
Chromium project) so a real layout/interaction regression on a
phone-sized viewport gets caught, not just desktop.

## Status: `chromium` project is in CI (sharded); `mobile-ios`/`mobile-android` are local-only

The `chromium` project runs in CI (`.github/workflows/ci.yml`, `e2e` job),
split into 2 parallel shards (`--shard=1/2`/`--shard=2/2`), each with its
own fresh service containers. The two mobile projects are **not** wired
into CI and should be run **one project at a time locally**, not
back-to-back in the same 5-minute window.

None of this is a stability gap in the app or in the tests themselves —
every spec passes cleanly in isolation — it's a real interaction with the
API's login rate limiter (`packages/config` → `RateLimitGuard`, see
`docs/security.md`). Every full-page navigation triggers a silent
`/auth/refresh` bootstrap call, and this suite has grown past the point
where running it all in one worker, in one continuous pass, stays under
the refresh endpoint's real 30-per-5-minutes-per-IP limit — confirmed
directly (a clean run of the then-14-test suite logged 32 refresh
calls; running all three local projects back-to-back logged 42). That's
the rate limiter doing exactly its job — weakening it to accommodate test
volume would be the wrong fix. CI stays under the limit by sharding
(each shard is its own job with its own fresh Redis, so counts never
carry over between shards); locally, either run one spec file/project at
a time, wait ~5 minutes between full runs, or clear the `ratelimit:*`
keys in your local Redis between runs. If the suite keeps growing, bump
the CI shard count rather than raising the limit.

## Running locally

1. Start Postgres + Redis (`docker compose up -d`, or your local
   services) and the API + web dev servers (`pnpm dev`).
2. Seed demo data: `pnpm db:seed`. The suite logs in as the seeded demo
   resident/guard/admin accounts documented in the repo root
   [README.md](../../README.md#demo-accounts).
3. From the repo root: `pnpm test:e2e` (all three projects), or
   `pnpm exec playwright test --config tests/e2e/playwright.config.ts --project=chromium`
   (swap in `mobile-ios` / `mobile-android`) to run just one.

Override the target URL with `E2E_BASE_URL` if the web app isn't on
`http://localhost:3000`. `mobile-ios` requires the WebKit browser binary:
`pnpm exec playwright install webkit` once, if not already present.

## Why not `webServer` auto-start

Playwright can start dev servers itself, but this repo already has an
established convention — `pnpm test:integration` requires Postgres/Redis
already running rather than starting them — and this suite follows the
same pattern for consistency, plus it needs seeded data that a freshly
auto-started server wouldn't have. CI is the exception: the `e2e` job
does start everything itself (fresh service containers per run mean no
seed-data or rate-limit carryover between CI runs), since there's no
persistent local environment to reuse there.
