import { defineConfig, devices } from '@playwright/test';

/**
 * Small, critical-path browser suite (Phase 4) — not a comprehensive UI
 * regression suite. Requires the API and web dev servers already running
 * against a seeded database, same convention as `pnpm test:integration`
 * requiring Postgres/Redis already running: this suite does not start
 * infrastructure for you (CI's `e2e` job is the exception - see
 * .github/workflows/ci.yml). See tests/e2e/README.md.
 *
 * CI runs the `chromium` project only. `mobile-ios`/`mobile-android` are
 * local-only: all three projects share the same demo accounts, and
 * running all three back-to-back trips the API's real refresh-endpoint
 * rate limit (confirmed, not a guess - see README.md "Status"). Each
 * project is fully stable in isolation.
 */
export default defineConfig({
  testDir: '.',
  timeout: 30_000,
  expect: { timeout: 5_000 },
  fullyParallel: false,
  // The three projects below replay the same spec against the same
  // hardcoded demo accounts (resident/guard/admin@demo.acceso.local) and
  // the same shared dev database - by default Playwright runs different
  // projects concurrently, so without this, three workers log in as the
  // same accounts and mutate the same org policy record at once, tripping
  // the real login rate limiter and racing each other's "restore the
  // original value" step. This suite's fixtures were never designed for
  // concurrent use, so force fully serial execution instead.
  workers: 1,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  // Desktop stays the primary project; the two mobile projects re-run the
  // same critical-path spec at real phone viewports/UAs (iOS Safari-shaped
  // and Android Chrome-shaped) since this app is used almost entirely on
  // phones in practice (resident inviting, visitor registering, guard
  // scanning) — see docs/mobile-strategy.md.
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile-ios', use: { ...devices['iPhone 14'] } },
    { name: 'mobile-android', use: { ...devices['Pixel 7'] } },
  ],
});
