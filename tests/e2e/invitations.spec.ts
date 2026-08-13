import { expect, test } from '@playwright/test';

/**
 * Critical path only (Phase 4): resident login -> create invitation ->
 * share screen -> detail -> revoke -> revoked status. Exercises the demo
 * seed data from `pnpm db:seed` (resident@demo.acceso.local / Casa 34) —
 * run that first against a database the suite is allowed to write to.
 */
const RESIDENT_EMAIL = 'resident@demo.acceso.local';
const RESIDENT_PASSWORD = 'DevPassword123!';

test('resident creates, views, and revokes an invitation', async ({ page }) => {
  await page.goto('/login');
  await page.locator('input[type="email"]').fill(RESIDENT_EMAIL);
  await page.locator('input[type="password"]').fill(RESIDENT_PASSWORD);
  await page.getByRole('button', { name: /entrar|sign in/i }).click();

  await expect(page).toHaveURL(/\/resident$/);

  await page
    .getByRole('link', { name: /invitar visitante|invite a visitor/i })
    .first()
    .click();
  await expect(page).toHaveURL(/\/resident\/invitations\/new$/);

  const visitorName = `Playwright Visitor ${Date.now()}`;
  await page.locator('#visitorName').fill(visitorName);

  const now = new Date();
  const start = new Date(now.getTime() + 60 * 60 * 1000);
  const end = new Date(now.getTime() + 2 * 60 * 60 * 1000);
  await page.locator('#validFrom').fill(toDateTimeLocal(start));
  await page.locator('#validUntil').fill(toDateTimeLocal(end));

  await page.getByRole('button', { name: /crear invitación|create invitation/i }).click();

  // Share screen: the secure link and its actions must be visible.
  await expect(page.getByText(visitorName)).toBeVisible();
  await expect(page.getByRole('button', { name: /copiar enlace|copy link/i })).toBeVisible();
  await expect(
    page.getByRole('button', { name: /compartir por whatsapp|share via whatsapp/i }),
  ).toBeVisible();
  const shareLinkText = await page.locator('p.break-all').textContent();
  expect(shareLinkText).toMatch(/\/i\//);

  // Detail page, via the list. exact: true avoids matching the "← Back
  // to my invitations" link, which contains the same substring.
  await page
    .getByRole('link', { name: /^(mis invitaciones|my invitations)$/i, exact: true })
    .click();
  await expect(page).toHaveURL(/\/resident\/invitations$/);
  await page.getByText(visitorName).click();
  await expect(page).toHaveURL(/\/resident\/invitations\/[^/]+$/);

  // Revoke.
  await page.getByRole('button', { name: /revocar invitación|revoke invitation/i }).click();
  await page.getByRole('button', { name: /sí, revocar|yes, revoke/i }).click();

  await expect(page.getByText(/revocada|revoked/i).first()).toBeVisible();
});

function toDateTimeLocal(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
