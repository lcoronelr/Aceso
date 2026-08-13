# Frontend E2E (Playwright)

A small, critical-path browser suite — not a full UI regression suite.
Currently covers one flow: resident login → create invitation → share
screen → detail → revoke → revoked status. See
[invitations.spec.ts](./invitations.spec.ts).

## Status: local-only, not in CI

This is **not** part of the CI `quality` gate yet. Wiring multi-service
Playwright into CI (server startup ordering, seed timing, an acceptable
flake budget) needs its own hardening pass — running it locally first
establishes whether the suite itself is reliable before that
investment. Promote it via `/run-skill-generator`-style verification
once it has proven stable across several runs, then add a step to
`.github/workflows/ci.yml`.

## Running locally

1. Start Postgres + Redis (`docker compose up -d`, or your local
   services) and the API + web dev servers (`pnpm dev`).
2. Seed demo data: `pnpm db:seed`. The suite logs in as the seeded demo
   resident (`resident@demo.acceso.local`), whose password is documented
   in the repo root [README.md](../../README.md#demo-accounts).
3. From the repo root: `pnpm test:e2e`.

Override the target URL with `E2E_BASE_URL` if the web app isn't on
`http://localhost:3000`.

## Why not `webServer` auto-start

Playwright can start dev servers itself, but this repo already has an
established convention — `pnpm test:integration` requires Postgres/Redis
already running rather than starting them — and this suite follows the
same pattern for consistency, plus it needs seeded data that a freshly
auto-started server wouldn't have.
