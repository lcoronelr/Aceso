import { defineConfig, devices } from '@playwright/test';

/**
 * Small, critical-path browser suite (Phase 4) — not a comprehensive UI
 * regression suite. Requires the API and web dev servers already running
 * against a seeded database, same convention as `pnpm test:integration`
 * requiring Postgres/Redis already running: this suite does not start
 * infrastructure for you. See tests/e2e/README.md.
 *
 * Deliberately NOT wired into CI yet (see README.md "Frontend E2E") —
 * multi-service Playwright CI needs its own hardening pass (server
 * startup ordering, seed timing, flake budget) before it belongs in the
 * required gate; run it locally via `pnpm test:e2e` for now.
 */
export default defineConfig({
  testDir: '.',
  timeout: 30_000,
  expect: { timeout: 5_000 },
  fullyParallel: false,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
