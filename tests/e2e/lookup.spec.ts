import { expect, test } from '@playwright/test';
import { fixtureFor, login } from './fixtures';

test('a guard admits a visitor without QR through a pass found by home and name', async ({
  page,
  browser,
}, testInfo) => {
  const fixture = fixtureFor(testInfo);
  await login(page, fixture.guardEmail, /\/security$/);

  await page.getByRole('button', { name: /buscar sin qr|find without qr/i }).click();
  await page.locator('#lookup-unit').selectOption({ label: 'Casa 34' });
  // A wrong home finds nothing: the resident's pass is the only basis.
  await page.locator('#lookup-name').fill('Carlos');
  await page.locator('#lookup-unit').selectOption({ label: 'Casa 12' });
  await page.getByRole('button', { name: /^buscar$|^search$/i }).click();
  await expect(page.getByRole('status')).toContainText(
    /no hay un pase válido|there is no pass valid/i,
  );

  await page.locator('#lookup-unit').selectOption({ label: 'Casa 34' });
  await page.getByRole('button', { name: /^buscar$|^search$/i }).click();
  const results = page.getByRole('list', { name: /pases encontrados|passes found/i });
  await expect(results.getByText(fixture.visitorName)).toBeVisible();
  await results
    .getByRole('button', { name: /^elegir$|^choose$/i })
    .first()
    .click();

  await expect(page.getByText(/pedí el documento|ask for an id document/i)).toBeVisible();
  await page.locator('#manual-reason').selectOption('QR_UNREADABLE');
  await page
    .getByRole('button', {
      name: /documento coincide · confirmar entrada|document matches · confirm entry/i,
    })
    .click();
  await expect(page.getByText(/entrada registrada|entry recorded/i).first()).toBeVisible();

  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  try {
    await login(admin, fixture.adminEmail, /\/admin$/);
    await admin.goto('/admin/access');
    await expect(
      admin.getByText(/sin qr \(búsqueda manual\)|without qr \(manual lookup\)/i).first(),
    ).toBeVisible();
  } finally {
    await adminContext.close();
  }
});
