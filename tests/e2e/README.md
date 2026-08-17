# Frontend E2E (Playwright)

A small, critical-path browser suite — not a full UI regression suite.
Currently covers one flow: resident login → create invitation → share
screen → detail → revoke → revoked status, replayed against three
projects (desktop Chrome, an iPhone-shaped WebKit project, an
Android-shaped Chromium project) so a real layout/interaction regression
on a phone-sized viewport gets caught, not just desktop. See
[invitations.spec.ts](./invitations.spec.ts).

## Status: `chromium` project is in CI; `mobile-ios`/`mobile-android` are local-only

The `chromium` project runs in CI (`.github/workflows/ci.yml`, `e2e` job).
The two mobile projects are **not** wired into CI and should be run
**one project at a time locally**, not back-to-back in the same 5-minute
window. This isn't a stability gap in the app or the mobile projects
themselves — each project passes 4/4 cleanly in isolation (verified
repeatedly for all three) — it's a real interaction with the API's login
rate limiter (`packages/config` → `RateLimitGuard`, see
`docs/security.md`). All three projects share the same hardcoded demo
accounts, and every full-page navigation triggers a silent
`/auth/refresh` bootstrap call; running all three projects' worth of
navigations back-to-back adds up to more than the refresh endpoint's
30-per-5-minutes-per-IP limit (confirmed by inspecting the Redis counter
directly: 42 recorded against a 30 limit after one full 3-project run).
That's the rate limiter doing exactly its job — weakening it to
accommodate a test suite would be the wrong fix. If you need to run all
three locally, either wait ~5 minutes between projects or clear the
`ratelimit:*` keys in your local Redis between runs.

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
