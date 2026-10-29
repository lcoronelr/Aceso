import { expect, test, type Page } from '@playwright/test';
const password = 'DevPassword123!';
async function platform(page: Page) {
  await page.goto('/login');
  await page.waitForLoadState('networkidle');
  await page.locator('input[type=email]').fill('superadmin@acceso.local');
  await page.locator('input[type=password]').fill(password);
  await page.getByRole('button', { name: /entrar|sign in/i }).click();
  await expect(page).toHaveURL(/\/platform$/);
}
async function create(page: Page, name: string, email: string, existing = false) {
  await page.goto('/platform');
  await page.getByRole('button', { name: /agregar organización|add organization/i }).click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('#org-name').fill(name);
  await dialog.locator('#org-admin-name').fill('Administradora de prueba');
  await dialog.locator('#org-admin-email').fill(email);
  if (existing) await dialog.locator('#org-account-mode').selectOption('EXISTING');
  await dialog.getByRole('button', { name: /^agregar$|^add$/i }).click();
  const link = dialog.locator('p.select-all');
  await expect(link).toBeVisible();
  const activationUrl = (await link.innerText()).trim();
  await expect(
    dialog.getByText(/no se enviaron correos reales|no real emails were sent/i),
  ).toBeVisible();
  await dialog.getByRole('link', { name: /administrar invitaciones|manage invitations/i }).click();
  await expect(page.getByText(/pendiente de aceptación|awaiting acceptance/i)).toBeVisible();
  return { activationUrl, organizationUrl: page.url() };
}

test('superadmin onboards a new administrator, then the same account accepts another community', async ({
  page,
  browser,
}) => {
  await platform(page);
  const run = Date.now();
  const email = `onboarding-${run}@example.test`;
  const first = await create(page, `Community One ${run}`, email);
  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  try {
    await admin.goto(first.activationUrl);
    await admin.locator('#password').fill(password);
    await admin.locator('#confirm-password').fill(password);
    await admin.locator('#accept-terms').check();
    await admin.getByRole('button', { name: /activar cuenta|activate account/i }).click();
    await admin.getByRole('button', { name: /entrar a mi comunidad|enter my community/i }).click();
    await expect(admin).toHaveURL(/\/admin$/);
    await expect(admin.getByRole('banner').getByText(`Community One ${run}`)).toBeVisible();
    await page.reload();
    await expect(page.getByText(/^activado$|^activated$/i)).toBeVisible();
    const second = await create(page, `Community Two ${run}`, email, true);
    await admin.goto(second.activationUrl);
    await expect(admin.locator('#password')).toHaveCount(0);
    await admin.getByRole('button', { name: /aceptar acceso|accept community access/i }).click();
    await admin.getByRole('button', { name: /entrar a mi comunidad|enter my community/i }).click();
    await expect(admin.getByRole('banner').getByText(`Community Two ${run}`)).toBeVisible();
    await admin.goto('/select-role');
    await expect(
      admin.getByRole('button', { name: new RegExp(`Community One ${run}`) }),
    ).toBeVisible();
    await expect(
      admin.getByRole('button', { name: new RegExp(`Community Two ${run}`) }),
    ).toBeVisible();
    await admin.getByRole('button', { name: new RegExp(`Community One ${run}`) }).click();
    await expect(admin.getByRole('banner').getByText(`Community One ${run}`)).toBeVisible();
  } finally {
    await adminContext.close();
  }
});

test('superadmin can resend and revoke a pending invitation without deleting the community', async ({
  page,
  browser,
}) => {
  await platform(page);
  const run = Date.now();
  const created = await create(page, `Pending Community ${run}`, `pending-${run}@example.test`);
  const section = page.locator('section', {
    has: page.getByRole('heading', {
      name: /administradores de la comunidad|community administrators/i,
    }),
  });
  await section.getByRole('button', { name: /reenviar invitación|resend invitation/i }).click();
  const fresh = section.locator('p.select-all');
  await expect(fresh).toBeVisible();
  const newLink = (await fresh.innerText()).trim();
  expect(newLink).not.toBe(created.activationUrl);
  await section.getByRole('button', { name: /revocar invitación|revoke invitation/i }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /revocar invitación|revoke invitation/i })
    .click();
  await expect(section.getByText(/invitación revocada|invitation revoked/i)).toBeVisible();
  const context = await browser.newContext();
  const invitee = await context.newPage();
  try {
    await invitee.goto(newLink);
    await expect(invitee.getByText(/el enlace no es válido|this link is invalid/i)).toBeVisible();
  } finally {
    await context.close();
  }
  await page.goto('/platform');
  await expect(page.getByText(`Pending Community ${run}`)).toBeVisible();
});
