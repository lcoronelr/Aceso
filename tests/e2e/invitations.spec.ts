import { expect, test } from '@playwright/test';
import { fixtureFor, login } from './fixtures';

/**
 * Critical path only (Phase 4): resident login -> create invitation ->
 * share screen -> detail -> revoke -> revoked status. Uses this project's
 * own fixture community (see fixtures.ts).
 */

test('resident creates, views, and revokes an invitation', async ({ page }, testInfo) => {
  await login(page, fixtureFor(testInfo).residentEmail, /\/resident$/);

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
  await page.locator('label', { hasText: /otra fecha y hora|another date and time/i }).click();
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

// The fixture org's timezone (packages/database/prisma/schema.prisma's
// Organization.timezone default) - the app interprets a submitted
// validFrom/validUntil wall-clock string in the ORGANIZATION's timezone,
// not the browser's. Formatting with plain Date.getHours()/getDate() etc.
// (this test-runner process's own ambient system timezone) only produces
// the intended instant by coincidence, when that ambient zone happens to
// match this constant - true on a dev machine set to America/Managua,
// false on a UTC CI runner, where it silently shifted validFrom six hours
// into the future and made every subsequent scan see a NOT_ACTIVE_YET
// pass instead of AUTHORIZED. Formatting explicitly in the org's timezone
// makes the result independent of whatever zone the test happens to run in.
const ORG_TIMEZONE = 'America/Managua';

function toDateTimeLocal(date: Date, timeZone: string = ORG_TIMEZONE): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const get = (type: string): string => parts.find((p) => p.type === type)?.value ?? '00';
  // formatToParts reports hour '24' at local midnight under hour12:false
  // in some ICU implementations - normalize to '00'.
  const hour = get('hour') === '24' ? '00' : get('hour');
  return `${get('year')}-${get('month')}-${get('day')}T${hour}:${get('minute')}`;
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
}, testInfo) => {
  const fixture = fixtureFor(testInfo);
  await login(page, fixture.residentEmail, /\/resident$/);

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
  await page.locator('label', { hasText: /otra fecha y hora|another date and time/i }).click();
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

/**
 * Phase 6 critical path, updated for the entry-only guard portal: resident
 * creates an invitation -> visitor registers and gets a QR pass -> guard
 * logs in (redirected straight to /security), looks up the pass (manual
 * code entry — camera hardware isn't emulated in CI, per
 * docs/architecture.md "Camera QR scanner"), completes the identity
 * check, and confirms entry -> the entry is visible on the guard's own
 * "Registro de entradas" (today) screen -> resident sees the entry
 * recorded on their invitation detail -> admin sees it on the tenant
 * access log and "Entradas de hoy" panel. Exit scanning was removed from
 * the product entirely (guards never check visitors on the way out), so
 * there is no exit half to this flow anymore — see
 * apps/api/src/access/access.service.ts::currentVisitors's doc comment
 * for why "currently inside" became "entered today."
 */
test('guard scans a visitor pass, confirms entry, and it is visible to the guard, resident, and admin', async ({
  page,
  browser,
}, testInfo) => {
  const fixture = fixtureFor(testInfo);
  await login(page, fixture.residentEmail, /\/resident$/);

  await page
    .getByRole('link', { name: /invitar visitante|invite a visitor/i })
    .first()
    .click();
  await expect(page).toHaveURL(/\/resident\/invitations\/new$/);

  // A unique document number per run matters here, not just the visitor
  // name: VisitorRegistrationService.findOrCreateVisitor reuses an
  // existing Visitor by documentLookupHash, and the "currently inside"
  // view joins the visitor's *current* fullName live — a hardcoded,
  // reused document number would let a stuck-inside AccessPass from an
  // unrelated earlier run (this run's own Visitor row, reused) show up
  // mislabeled with this run's name, making the later "no longer
  // current" assertion flaky against a long-lived dev database.
  const runId = Date.now();
  const visitorName = `Playwright Gate Visitor ${runId}`;
  const documentNumber = `001-${String(runId).slice(-6)}-0009Y`;
  await page.locator('#visitorName').fill(visitorName);

  // Immediately active window, so the guard can confirm entry right away.
  const now = new Date();
  const start = new Date(now.getTime());
  const end = new Date(now.getTime() + 2 * 60 * 60 * 1000);
  await page.locator('label', { hasText: /otra fecha y hora|another date and time/i }).click();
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
  await visitorPage.locator('#documentNumber').fill(documentNumber);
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
  await login(guardPage, fixture.guardEmail, /\/security$/);

  await guardPage
    .getByRole('button', { name: /ingresar código manualmente|enter code manually/i })
    .click();
  await guardPage.getByLabel(/código del pase|pass code/i).fill(passToken);
  await guardPage.getByRole('button', { name: /^buscar$|^look up$/i }).click();

  await expect(guardPage.getByText(/pase válido|valid pass/i).first()).toBeVisible();
  await expect(guardPage.getByText(visitorName)).toBeVisible();
  await guardPage.getByRole('button', { name: /documento coincide|document matches/i }).click();
  await guardPage.getByRole('button', { name: /confirmar entrada|confirm entry/i }).click();
  await expect(guardPage.getByText(/entrada registrada|entry recorded/i).first()).toBeVisible();

  // The guard's own "Registro de entradas" (today) screen shows this entry.
  await guardPage.getByRole('button', { name: /escanear siguiente|scan next/i }).click();
  await guardPage.getByRole('button', { name: /registro de entradas|entry log/i }).click();
  await expect(guardPage.getByText(/^hoy$|^today$/i)).toBeVisible();
  await expect(guardPage.getByText(visitorName)).toBeVisible();
  await guardPage.getByRole('button', { name: /volver al escáner|back to scanner/i }).click();

  // Resident sees the entry.
  await page.goto('/resident/invitations');
  await page.getByText(visitorName).click();
  await expect(page.getByText(/entrada registrada|entry recorded/i).first()).toBeVisible();

  // Resident sees the in-app entry notification (Phase 7).
  await page.goto('/resident/notifications');
  await expect(page.getByText(visitorName).first()).toBeVisible();

  // Back to the invitation detail page — the exit assertion below reloads
  // this same page, so `page` must be pointed at it again first.
  await page.goto('/resident/invitations');
  await page.getByText(visitorName).click();

  // Admin sees it on the tenant access log and the "Entradas de hoy" panel
  // (AccessService.currentVisitors, now "entered today" rather than
  // "currently inside" — see its doc comment).
  const adminContext = await browser.newContext();
  const adminPage = await adminContext.newPage();
  await login(adminPage, fixture.adminEmail, /\/admin$/);
  const adminMenu = adminPage.getByRole('button', { name: /^menú$|^menu$/i });
  if (await adminMenu.isVisible()) await adminMenu.click();
  await adminPage.getByRole('link', { name: /historial de acceso|access log/i }).click();
  await expect(adminPage).toHaveURL(/\/admin\/access$/);
  await expect(adminPage.getByText(visitorName).first()).toBeVisible();
  await expect(adminPage.getByText(/entradas de hoy|today's entries/i)).toBeVisible();
  const todaysEntriesRows = adminPage
    .locator('section', { hasText: /entradas de hoy|today's entries/i })
    .locator('li');
  await expect(todaysEntriesRows.filter({ hasText: visitorName })).toHaveCount(1);

  await guardContext.close();
  await adminContext.close();
});

/**
 * Phase 7 critical path: an org admin loads /admin/settings, changes a
 * safe policy field, confirms it persisted, then restores the original
 * value — proving the settings UI round-trips correctly against the real
 * API without needing a fresh fixture per assertion.
 */
test('admin loads settings, changes a safe policy value, and restores it', async ({
  page,
}, testInfo) => {
  await login(page, fixtureFor(testInfo).adminEmail, /\/admin$/);

  const adminMenu = page.getByRole('button', { name: /^menú$|^menu$/i });
  if (await adminMenu.isVisible()) await adminMenu.click();
  await page.getByRole('link', { name: /configuración|settings/i }).click();
  await expect(page).toHaveURL(/\/admin\/settings$/);

  await page.getByRole('button', { name: /invitaciones|invitations/i }).click();
  const durationInput = page.locator('#max-invitation-duration');
  await expect(durationInput).toBeVisible();
  const originalValue = await durationInput.inputValue();

  await durationInput.fill('48');
  await durationInput.blur();
  await expect(page.getByText(/cambios guardados|changes saved/i)).toBeVisible();

  await page.reload();
  await page.getByRole('button', { name: /invitaciones|invitations/i }).click();
  await expect(page.locator('#max-invitation-duration')).toHaveValue('48');

  // Restore the original value so this test is safe to run repeatedly.
  await page.locator('#max-invitation-duration').fill(originalValue);
  await page.locator('#max-invitation-duration').blur();
  await expect(page.getByText(/cambios guardados|changes saved/i)).toBeVisible();
});

/**
 * The resident sees the latest gate attempt next to the pass status: a
 * denial for a missing ID is shown without revoking or using the pass, and
 * a later successful entry replaces it as the latest attempt.
 */
test('a denied attempt is shown to the resident, then a successful retry supersedes it', async ({
  page,
  browser,
}, testInfo) => {
  const fixture = fixtureFor(testInfo);
  await login(page, fixture.residentEmail, /\/resident$/);
  await page.goto('/resident/invitations/new');
  const runId = Date.now();
  const visitorName = `Playwright Denied Visitor ${runId}`;
  await page.locator('#visitorName').fill(visitorName);
  await page.getByRole('button', { name: /crear invitación|create invitation/i }).click();
  const invitationUrl = (await page.locator('p.break-all').textContent())!.trim();

  const visitorContext = await browser.newContext();
  const visitorPage = await visitorContext.newPage();
  await visitorPage.goto(invitationUrl);
  await visitorPage.locator('#fullName').fill(visitorName);
  await visitorPage.locator('#documentType').selectOption('CEDULA');
  await visitorPage.locator('#documentNumber').fill(`001-${String(runId).slice(-6)}-0003D`);
  await visitorPage.locator('input[type="checkbox"]').check();
  await visitorPage
    .getByRole('button', { name: /completar registro|complete registration/i })
    .click();
  await expect(visitorPage).toHaveURL(/\/p\//);
  const passToken = new URL(visitorPage.url()).pathname.split('/').pop()!;
  await visitorContext.close();

  const guardContext = await browser.newContext();
  const guard = await guardContext.newPage();
  const lookUp = async () => {
    await guard
      .getByRole('button', { name: /ingresar código manualmente|enter code manually/i })
      .click();
    await guard.getByLabel(/código del pase|pass code/i).fill(passToken);
    await guard.getByRole('button', { name: /^buscar$|^look up$/i }).click();
    await expect(guard.getByText(visitorName)).toBeVisible();
  };
  await login(guard, fixture.guardEmail, /\/security$/);

  // 1. Denied: no ID presented.
  await lookUp();
  await guard.getByRole('button', { name: /no presentó documento|no document/i }).click();
  await expect(guard.getByText(/acceso denegado|access denied/i).first()).toBeVisible();

  await page.goto('/resident/invitations');
  const row = page.getByRole('row', { name: new RegExp(visitorName) });
  await expect(row).toContainText(
    /entrada denegada — no presentó documento|entry denied — id not presented/i,
  );
  await row.click();
  const pass = page.getByText(/^(pase de acceso|access pass)$/i).locator('..');
  await expect(pass).toContainText(/activo|active/i);
  await expect(page.getByText(/último intento en la entrada|latest gate attempt/i)).toBeVisible();
  await expect(
    page.getByText(/no revoca ni usa el pase|does not revoke or use the pass/i),
  ).toBeVisible();

  // 2. Admitted after showing the ID: the latest attempt becomes the entry.
  await guard.getByRole('button', { name: /escanear otro|scan another/i }).click();
  await lookUp();
  await guard.getByRole('button', { name: /documento coincide|document matches/i }).click();
  await guard.getByRole('button', { name: /confirmar entrada|confirm entry/i }).click();
  await expect(guard.getByText(/entrada registrada|entry recorded/i).first()).toBeVisible();
  await guardContext.close();

  await page.reload();
  await expect(page.getByText(/entrada confirmada|entry confirmed/i).first()).toBeVisible();
  await expect(page.getByText(/entrada denegada|entry denied/i)).toHaveCount(0);
  // A single-use pass is used by the confirmed entry, never by the denial.
  await expect(pass).toContainText(/usado|used/i);
});
