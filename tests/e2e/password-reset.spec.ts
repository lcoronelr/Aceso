import { expect, test } from '@playwright/test';
import { fixtureFor, issuePasswordResetToken, login, PASSWORD } from './fixtures';

test('a resident recovers access with a single-use reset link', async ({
  page,
  browser,
}, testInfo) => {
  const { recoveryEmail } = fixtureFor(testInfo);
  const newPassword = `Recovered-${Date.now()}`;

  // An already signed-in device, which the reset must sign out.
  const otherDevice = await browser.newContext();
  const otherPage = await otherDevice.newPage();
  await login(otherPage, recoveryEmail, /\/resident$/);

  // Request: same confirmation for any address.
  await page.goto('/login');
  await page.getByRole('link', { name: /olvidaste tu contraseña|forgot your password/i }).click();
  await expect(page).toHaveURL(/\/forgot-password$/);
  await page.locator('#email').fill(recoveryEmail);
  await page.getByRole('button', { name: /enviar enlace|send link/i }).click();
  await expect(page.getByRole('main').getByRole('status')).toContainText(
    /si la cuenta está activa|if this is an active account/i,
  );

  // Complete.
  const token = await issuePasswordResetToken(recoveryEmail);
  await page.goto(`/reset-password?token=${token}`);
  await expect(page.getByText(recoveryEmail)).toBeVisible();
  await page.locator('#password').fill(newPassword);
  await page.locator('#confirm-password').fill(`${newPassword}-typo`);
  await page.getByRole('button', { name: /guardar contraseña|save password/i }).click();
  await expect(page.getByRole('main').getByRole('alert')).toBeVisible();
  await page.locator('#confirm-password').fill(newPassword);
  await page.getByRole('button', { name: /guardar contraseña|save password/i }).click();
  await expect(page.getByRole('main').getByRole('status')).toContainText(
    /contraseña fue cambiada|password was changed/i,
  );

  // The link works once.
  await page.goto(`/reset-password?token=${token}`);
  await expect(page.getByRole('main').getByRole('alert')).toContainText(/no es válido|invalid/i);

  // The other device was signed out; the old password no longer works; the new one does.
  await otherPage.reload();
  await expect(otherPage).toHaveURL(/\/login/);
  await otherDevice.close();
  await page.goto('/login');
  await page.waitForLoadState('networkidle');
  await page.locator('input[type="email"]').fill(recoveryEmail);
  await page.locator('input[type="password"]').fill(PASSWORD);
  await page.getByRole('button', { name: /entrar|sign in/i }).click();
  await expect(page.getByRole('main').getByRole('alert')).toBeVisible();
  await page.locator('input[type="password"]').fill(newPassword);
  await page.getByRole('button', { name: /entrar|sign in/i }).click();
  await expect(page).toHaveURL(/\/resident$/);
});
