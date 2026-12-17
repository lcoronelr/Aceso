import { expect, type Page, type TestInfo } from '@playwright/test';

/**
 * Per-project accounts created by packages/database/prisma/e2e-fixtures.ts
 * (`pnpm --filter @acceso/database db:seed:e2e`). Each Playwright project
 * gets its own community, so projects never share accounts, settings,
 * blocklist state, or rate-limit buckets. Keep in sync with that script.
 */
export const PASSWORD = process.env.E2E_PASSWORD ?? '';
if (!PASSWORD || PASSWORD.length < 24)
  throw new Error('Run pnpm verify:e2e to generate an isolated test password.');
export const SUPERADMIN_EMAIL = 'superadmin@acceso.local';

export function fixtureFor(testInfo: TestInfo) {
  const slug = testInfo.project.name;
  const email = (role: string) => `${role}.${slug}@e2e.acceso.test`;
  return {
    adminEmail: email('admin'),
    residentEmail: email('resident'),
    guardEmail: email('guard'),
    recoveryEmail: email('recovery'),
    passToken: `e2e-pass-${slug}`,
    visitorName: `Carlos Visitante ${slug}`,
  };
}

export async function login(page: Page, email: string, expectedPath?: RegExp): Promise<void> {
  await page.goto('/login');
  await page.waitForLoadState('networkidle');
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(PASSWORD);
  await page.getByRole('button', { name: /entrar|sign in/i }).click();
  if (expectedPath) await expect(page).toHaveURL(expectedPath);
}

/**
 * The real reset link only exists in the (development) email the API
 * "sends", so tests issue their own token row directly in the isolated
 * e2e database — the same shape PasswordResetService creates.
 * DATABASE_URL is the e2e database (scripts/verify-e2e.sh exports it).
 */
export async function issuePasswordResetToken(email: string): Promise<string> {
  const databaseUrl = process.env.DATABASE_URL ?? '';
  if (!new URL(databaseUrl).pathname.endsWith('_e2e')) {
    throw new Error('issuePasswordResetToken only runs against an *_e2e database.');
  }
  const { createHash, randomBytes } = await import('node:crypto');
  const { PrismaClient } = await import('../../packages/database/generated/client/index.js');
  const prisma = new PrismaClient();
  try {
    const raw = randomBytes(32).toString('base64url');
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    await prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: createHash('sha256').update(raw, 'utf8').digest('hex'),
        expiresAt: new Date(Date.now() + 30 * 60 * 1000),
      },
    });
    return raw;
  } finally {
    await prisma.$disconnect();
  }
}
