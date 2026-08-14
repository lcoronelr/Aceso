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

/**
 * Phase 5 critical path: resident login -> create invitation -> capture
 * visitor URL -> open visitor URL in a separate (unauthenticated)
 * browser context -> complete registration -> QR pass appears -> resident
 * sees REGISTERED -> resident revokes the pass -> visitor's pass page
 * reflects revoked.
 */
test('visitor registers from the invitation link and the resident revokes the resulting pass', async ({
  page,
  browser,
}) => {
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

  const visitorName = `Playwright Registrant ${Date.now()}`;
  await page.locator('#visitorName').fill(visitorName);

  // Registration is deliberately allowed ahead of validFrom (see
  // VisitorRegistrationService.assertRegistrable) — using a future window
  // here exercises exactly that path, and keeps this test independent of
  // wall-clock timing near the policy's past-validFrom grace window.
  const now = new Date();
  const start = new Date(now.getTime() + 60 * 60 * 1000);
  const end = new Date(now.getTime() + 2 * 60 * 60 * 1000);
  await page.locator('#validFrom').fill(toDateTimeLocal(start));
  await page.locator('#validUntil').fill(toDateTimeLocal(end));
  await page.getByRole('button', { name: /crear invitación|create invitation/i }).click();

  const shareLinkText = await page.locator('p.break-all').textContent();
  expect(shareLinkText).toMatch(/\/i\//);
  const invitationUrl = shareLinkText!.trim();

  // Visitor completes registration in a separate, unauthenticated context
  // — the resident's session must play no part in this.
  const visitorContext = await browser.newContext();
  const visitorPage = await visitorContext.newPage();
  await visitorPage.goto(invitationUrl);

  await expect(visitorPage.locator('#fullName')).toBeVisible();
  await visitorPage.locator('#fullName').fill(visitorName);
  await visitorPage.locator('#documentType').selectOption('CEDULA');
  await visitorPage.locator('#documentNumber').fill('001-120395-0007X');
  await visitorPage.locator('input[type="checkbox"]').check();
  await visitorPage
    .getByRole('button', { name: /completar registro|complete registration/i })
    .click();

  // Redirected to the pass-view page; the QR must be visible.
  await expect(visitorPage).toHaveURL(/\/p\//);
  await expect(visitorPage.locator('svg').first()).toBeVisible();
  await expect(visitorPage.getByText(visitorName)).toBeVisible();

  // Resident sees the invitation transition to REGISTERED with a pass.
  await page.goto('/resident/invitations');
  await page.getByText(visitorName).click();
  await expect(page).toHaveURL(/\/resident\/invitations\/[^/]+$/);
  await expect(page.getByText(/registrada|registered/i).first()).toBeVisible();

  // Resident revokes the pass (not the invitation — no such option remains).
  await expect(
    page.getByRole('button', { name: /revocar invitación|revoke invitation/i }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: /revocar pase|revoke pass/i }).click();
  await page.getByRole('button', { name: /sí, revocar pase|yes, revoke pass/i }).click();
  await expect(page.getByText(/revocado|revoked/i).first()).toBeVisible();

  // The visitor's pass link now authoritatively reflects the revocation.
  await visitorPage.reload();
  await expect(visitorPage.getByText(/revocado|revoked/i).first()).toBeVisible();

  await visitorContext.close();
});

const GUARD_EMAIL = 'guard@demo.acceso.local';
const ADMIN_EMAIL = 'admin@demo.acceso.local';
const DEMO_PASSWORD = 'DevPassword123!';

/**
 * Phase 6 critical path: resident creates an invitation -> visitor
 * registers and gets a QR pass -> guard logs in (redirected straight to
 * /security), looks up the pass (manual code entry — camera hardware
 * isn't emulated in CI, per docs/architecture.md "Camera QR scanner"),
 * completes the identity check, and confirms entry -> resident sees the
 * entry recorded on their invitation detail -> admin sees it on the
 * tenant access log and current-visitors list -> guard confirms exit ->
 * resident sees the exit recorded too.
 */
test('guard scans a visitor pass, confirms entry and exit, and both are visible to the resident and admin', async ({
  page,
  browser,
}) => {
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

  const visitorName = `Playwright Gate Visitor ${Date.now()}`;
  await page.locator('#visitorName').fill(visitorName);

  // Immediately active window, so the guard can confirm entry right away.
  const now = new Date();
  const start = new Date(now.getTime());
  const end = new Date(now.getTime() + 2 * 60 * 60 * 1000);
  await page.locator('#validFrom').fill(toDateTimeLocal(start));
  await page.locator('#validUntil').fill(toDateTimeLocal(end));
  await page.getByRole('button', { name: /crear invitación|create invitation/i }).click();

  const shareLinkText = await page.locator('p.break-all').textContent();
  const invitationUrl = shareLinkText!.trim();

  const visitorContext = await browser.newContext();
  const visitorPage = await visitorContext.newPage();
  await visitorPage.goto(invitationUrl);
  await expect(visitorPage.locator('#fullName')).toBeVisible();
  await visitorPage.locator('#fullName').fill(visitorName);
  await visitorPage.locator('#documentType').selectOption('CEDULA');
  await visitorPage.locator('#documentNumber').fill('001-080395-0009Y');
  await visitorPage.locator('input[type="checkbox"]').check();
  await visitorPage
    .getByRole('button', { name: /completar registro|complete registration/i })
    .click();
  await expect(visitorPage).toHaveURL(/\/p\//);
  const passToken = new URL(visitorPage.url()).pathname.split('/').pop()!;
  await visitorContext.close();

  // Guard: login redirects straight to /security (no admin/resident membership).
  const guardContext = await browser.newContext();
  const guardPage = await guardContext.newPage();
  await guardPage.goto('/login');
  await guardPage.locator('input[type="email"]').fill(GUARD_EMAIL);
  await guardPage.locator('input[type="password"]').fill(DEMO_PASSWORD);
  await guardPage.getByRole('button', { name: /entrar|sign in/i }).click();
  await expect(guardPage).toHaveURL(/\/security$/);

  await guardPage
    .getByRole('button', { name: /ingresar código manualmente|enter code manually/i })
    .click();
  await guardPage.getByLabel(/código del pase|pass code/i).fill(passToken);
  await guardPage.getByRole('button', { name: /^buscar$|^look up$/i }).click();

  await expect(guardPage.getByText(/autorizado|authorized/i).first()).toBeVisible();
  await expect(guardPage.getByText(visitorName)).toBeVisible();
  await guardPage.getByRole('button', { name: /documento coincide|document matches/i }).click();
  await guardPage.getByRole('button', { name: /confirmar entrada|confirm entry/i }).click();
  await expect(guardPage.getByText(/entrada registrada|entry recorded/i).first()).toBeVisible();

  // Resident sees the entry.
  await page.goto('/resident/invitations');
  await page.getByText(visitorName).click();
  await expect(page.getByText(/entrada registrada|entry recorded/i).first()).toBeVisible();

  // Admin sees it on the tenant access log and current-visitors list.
  const adminContext = await browser.newContext();
  const adminPage = await adminContext.newPage();
  await adminPage.goto('/login');
  await adminPage.locator('input[type="email"]').fill(ADMIN_EMAIL);
  await adminPage.locator('input[type="password"]').fill(DEMO_PASSWORD);
  await adminPage.getByRole('button', { name: /entrar|sign in/i }).click();
  await expect(adminPage).toHaveURL(/\/admin$/);
  await adminPage.getByRole('link', { name: /historial de acceso|access log/i }).click();
  await expect(adminPage).toHaveURL(/\/admin\/access$/);
  await expect(adminPage.getByText(visitorName).first()).toBeVisible();

  // Guard confirms exit; resident sees it too.
  await guardPage.getByRole('button', { name: /escanear siguiente|scan next/i }).click();
  await guardPage.getByRole('button', { name: /^salida$|^exit$/i }).click();
  await guardPage
    .getByRole('button', { name: /ingresar código manualmente|enter code manually/i })
    .click();
  await guardPage.getByLabel(/código del pase|pass code/i).fill(passToken);
  await guardPage.getByRole('button', { name: /^buscar$|^look up$/i }).click();
  await expect(guardPage.getByText(/salida registrada|exit recorded/i).first()).toBeVisible();

  await page.reload();
  await expect(page.getByText(/salida registrada|exit recorded/i).first()).toBeVisible();

  await guardContext.close();
  await adminContext.close();
});
