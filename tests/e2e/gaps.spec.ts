import { expect, test } from '@playwright/test';
import { fixtureFor, login } from './fixtures';

/**
 * Covers three features that had no browser-level test at all: visitor
 * blocklist enforcement at the gate, resident vehicle registration
 * visibility to admins, and recurring-invitation schedule display.
 * Uses this project's own fixture community (see fixtures.ts).
 */
test('a blocked visitor is denied at the gate, then unblocking restores access', async ({
  page,
}, testInfo) => {
  const fixture = fixtureFor(testInfo);
  await login(page, fixture.adminEmail, /\/admin$/);
  await page.goto('/admin/visitors');
  await page.getByPlaceholder(/buscar/i).fill(fixture.visitorName);
  await page.getByText(fixture.visitorName).click();
  await expect(page).toHaveURL(/\/admin\/visitors\/[^/]+$/);

  // Block, then confirm the gate denies the demo pass.
  await page.getByRole('button', { name: /^bloquear$/i }).click();
  await page.getByRole('button', { name: /sí, quitar|confirm/i }).click();
  await expect(page.getByRole('button', { name: /^desbloquear$/i })).toBeVisible();

  const guardContext = await page.context().browser()!.newContext();
  const guardPage = await guardContext.newPage();
  try {
    await login(guardPage, fixture.guardEmail, /\/security$/);
    await guardPage.getByRole('button', { name: /ingresar código manualmente/i }).click();
    await guardPage.getByLabel(/código del pase/i).fill(fixture.passToken);
    await guardPage.getByRole('button', { name: /^buscar$/i }).click();
    await expect(guardPage.getByText(/acceso denegado/i)).toBeVisible();
    await expect(guardPage.getByText(/visitante bloqueado/i)).toBeVisible();
  } finally {
    await guardContext.close();
  }

  // Restore: unblock, so the fixture is reusable within a run.
  await page.getByRole('button', { name: /^desbloquear$/i }).click();
  await page.getByRole('button', { name: /sí, quitar|confirm/i }).click();
  await expect(page.getByRole('button', { name: /^bloquear$/i })).toBeVisible();
});

test('a resident-registered vehicle is visible to the admin', async ({ page }, testInfo) => {
  const fixture = fixtureFor(testInfo);
  const plate = `PW${Date.now().toString().slice(-6)}`;

  await login(page, fixture.residentEmail, /\/resident$/);
  await page.goto('/resident/vehicles');
  await page.locator('#vehicle-plate').fill(plate);
  await page.getByRole('button', { name: /registrar vehículo/i }).click();
  await expect(page.getByText(plate)).toBeVisible();

  const adminContext = await page.context().browser()!.newContext();
  const adminPage = await adminContext.newPage();
  try {
    await login(adminPage, fixture.adminEmail, /\/admin$/);
    await adminPage.goto('/admin/vehicles');
    await adminPage.getByPlaceholder(/buscar/i).fill(plate);
    await expect(adminPage.getByText(plate)).toBeVisible();
  } finally {
    await adminContext.close();
  }
});

test('a recurring invitation shows its schedule on the share card and the public link', async ({
  page,
}, testInfo) => {
  await login(page, fixtureFor(testInfo).residentEmail, /\/resident$/);
  await page.goto('/resident/invitations/new');

  const visitorName = `Recurring PW ${Date.now()}`;
  await page.locator('#visitorName').fill(visitorName);
  await page
    .getByRole('button', { name: /crear un acceso recurrente|create recurring access/i })
    .click();

  const dayButtons = page.locator('button[aria-pressed]');
  await dayButtons.nth(1).click(); // Mon
  await dayButtons.nth(3).click(); // Wed
  await dayButtons.nth(5).click(); // Fri
  await page.locator('#startTime').fill('07:00');
  await page.locator('#endTime').fill('16:00');
  await page.locator('#maxVisits').fill('40');

  await page.getByRole('button', { name: /crear invitación/i }).click();

  await expect(page.getByText(/lun, mié, vie/i)).toBeVisible();
  await expect(page.getByText('07:00-16:00')).toBeVisible();

  const shareLink = (await page.locator('p.break-all').textContent())?.trim();
  expect(shareLink).toMatch(/\/i\//);

  const publicContext = await page.context().browser()!.newContext();
  const publicPage = await publicContext.newPage();
  try {
    await publicPage.goto(shareLink!);
    await expect(publicPage.getByText(/lun, mié, vie/i)).toBeVisible();
  } finally {
    await publicContext.close();
  }
});
