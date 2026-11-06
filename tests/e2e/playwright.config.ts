import { defineConfig, devices } from '@playwright/test';

/**
 * Critical-path browser suite. Run it with `pnpm verify:e2e` (isolated
 * database/Redis/ports, production builds — see README.md); CI runs the
 * same script once per project.
 */
export default defineConfig({
  testDir: '.',
  timeout: 30_000,
  // A stalled browser launch must fail the run, never hang it.
  globalTimeout: 20 * 60_000,
  expect: { timeout: 5_000 },
  fullyParallel: false,
  // Each project has its own fixture community, so projects no longer
  // interfere; one worker keeps a single local run predictable on laptops.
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
