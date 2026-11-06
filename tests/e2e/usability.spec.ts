import { expect, test, type Page, type Route } from '@playwright/test';

// Deterministic browser-level failures exercise the actual UI without changing shared demo data.
const unit = {
  unitId: 'unit',
  organizationId: 'org',
  organizationName: 'Comunidad de prueba',
  organizationTimezone: 'America/Managua',
  displayName: 'Casa 12',
  code: '12',
  relationshipType: 'OWNER',
  isPrimary: true,
  invitationPolicy: {
    maxInvitationDurationHours: 24,
    maxFutureInvitationDays: 14,
    allowDayPass: true,
    allowRecurringAccess: true,
    allowResidentVehiclePlate: true,
    maxRecurringDurationDays: 90,
    maxRecurringVisitsCap: 500,
  },
};
const gate = {
  gateId: 'gate',
  organizationId: 'org',
  organizationName: 'Comunidad de prueba',
  name: 'Entrada principal',
  code: 'MAIN',
};
const scan = {
  decision: 'AUTHORIZED',
  identityCheckRequired: true,
  organizationTimezone: 'America/Managua',
  visitor: { name: 'Visita de prueba', document: null },
  destination: { label: 'Casa 12' },
  pass: {
    type: 'DAY_PASS',
    validFrom: '2026-09-10T00:00:00Z',
    validUntil: '2026-09-11T23:00:00Z',
    remainingUses: null,
    recurrence: null,
  },
};
const summary = {
  units: 1,
  residents: 1,
  guards: 1,
  gates: 1,
  activeInvitations: 2,
  visitorsCurrentlyInside: 1,
  entriesToday: 7,
  deniedEntriesToday: 0,
};
const emptyList = { data: [], pagination: { page: 1, limit: 5, total: 0, totalPages: 0 } };

async function mockSession(
  page: Page,
  role: string,
  override?: (route: Route, path: string) => Promise<boolean>,
) {
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (override && (await override(route, path))) return;
    const responses: Record<string, unknown> = {
      '/auth/refresh': { accessToken: 'browser-test-token' },
      '/auth/me': {
        id: 'user',
        email: 'person@example.test',
        fullName: 'Persona de prueba',
        platformRole: null,
        memberships: [{ organizationId: 'org', organizationName: 'Comunidad de prueba', role }],
      },
      '/me/units': [unit],
      '/me/gates': [gate],
      '/me/invitations': emptyList,
      '/me/notifications': emptyList,
      '/me/notifications/unread-count': { count: 2 },
      '/organizations/org/dashboard': summary,
      '/organizations/org/access': emptyList,
      '/security/gates/gate/scan': scan,
    };
    const payload = responses[path];
    await route.fulfill({
      status: payload === undefined ? 404 : 200,
      contentType: 'application/json',
      body: JSON.stringify(payload ?? { error: { code: 'NOT_FOUND' } }),
    });
  });
}

test('a failed confirmation leaves eligibility and retries the original action', async ({
  page,
}) => {
  const requests: unknown[] = [];
  let entryServiceHealthy = false;
  await mockSession(page, 'SECURITY_GUARD', async (route, path) => {
    if (!path.endsWith('/entries')) return false;
    requests.push(route.request().postDataJSON());
    await route.fulfill({
      status: entryServiceHealthy ? 201 : 503,
      contentType: 'application/json',
      body: JSON.stringify(
        !entryServiceHealthy
          ? { error: { code: 'INTERNAL_ERROR', message: 'Unavailable' } }
          : { ...scan, event: { id: 'entry', occurredAt: '2026-09-10T15:00:00Z' } },
      ),
    });
    return true;
  });
  await page.goto('/security');
  await page.getByRole('button', { name: /ingresar código|enter code/i }).click();
  await page.locator('form input').fill('https://example.test/p/visitor-token');
  await page.getByRole('button', { name: /^buscar$|^look up$/i }).click();
  await expect(page.getByText(/pase válido|valid pass/i)).toBeVisible();
  await expect(page.getByText(/entrada registrada|entry recorded/i)).toHaveCount(0);
  await page.getByRole('button', { name: /documento coincide|document matches/i }).click();
  await page.getByRole('button', { name: /confirmar entrada|confirm entry/i }).click();
  await expect(
    page.getByRole('heading', { name: /confirmación pendiente|confirmation pending/i }),
  ).toBeVisible();
  await expect(page.getByText(/pase válido|valid pass/i)).toHaveCount(0);
  entryServiceHealthy = true;
  await page.getByRole('button', { name: /comprobar resultado|check result/i }).click();
  await expect(page.getByText(/entrada registrada|entry recorded/i)).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(requests[1]).toEqual(requests[0]);
  expect(requests[0]).toMatchObject({ token: 'visitor-token', identityCheck: 'MATCHED' });
});

test('mobile navigation remains reachable and the menu restores keyboard focus', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockSession(page, 'RESIDENT');
  await page.goto('/resident');
  await expect(
    page.getByRole('link', { name: /invitar visitante|invite a visitor/i }).first(),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: /mis invitaciones|my invitations/i })).toBeVisible();
  await expect(page.getByRole('link', { name: /notificaciones|notifications/i })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  const menuButton = page.getByRole('button', { name: /^menú$|^menu$/i });
  await menuButton.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(menuButton).toBeFocused();
});

// Error/recovery mocks switch on explicit state the test flips, never on
// request counts: dev-mode React (StrictMode) and polling may issue extra
// initial requests, so "the first request" is not a stable fact.
test('admin refresh failure preserves the last successful dashboard', async ({ page }) => {
  let dashboardHealthy = true;
  await mockSession(page, 'ORGANIZATION_ADMIN', async (route, path) => {
    if (path !== '/organizations/org/dashboard') return false;
    await route.fulfill({
      status: dashboardHealthy ? 200 : 503,
      contentType: 'application/json',
      body: JSON.stringify(dashboardHealthy ? summary : { error: { code: 'INTERNAL_ERROR' } }),
    });
    return true;
  });
  await page.goto('/admin');
  const entriesCard = page
    .getByRole('link')
    .filter({ hasText: /entradas (de )?hoy|entries today/i });
  await expect(entriesCard).toContainText('7');
  dashboardHealthy = false;
  await page.getByRole('button', { name: /^actualizar$|^refresh$/i }).click();
  await expect(
    page.getByText(/última información disponible|last available information/i),
  ).toBeVisible();
  await expect(entriesCard).toContainText('7');
  await expect(page.locator('a[href^="/resident"]')).toHaveCount(0);
});

test('a normal visit today needs only a name and shows a plain-language summary', async ({
  page,
}) => {
  // 12:00 UTC = 06:00 in the community (America/Managua).
  await page.clock.setFixedTime(new Date('2026-09-10T12:00:00Z'));
  const submitted: Record<string, unknown>[] = [];
  await mockSession(page, 'RESIDENT', async (route, path) => {
    if (path !== '/me/invitations' || route.request().method() !== 'POST') return false;
    submitted.push(route.request().postDataJSON());
    await route.fulfill({ status: 503, json: { error: { code: 'INTERNAL_ERROR' } } });
    return true;
  });
  await page.goto('/resident/invitations/new');

  // One home: shown as the destination, no selector to decide on.
  await expect(page.locator('#unitId')).toHaveCount(0);
  await expect(page.locator('form').getByText('Casa 12').first()).toBeVisible();
  // Dates and access type are not asked for up front.
  await expect(page.locator('#validFrom')).toHaveCount(0);
  await expect(page.getByRole('radio', { name: /^hoy$|^today$/i })).toBeChecked();
  await expect(page.locator('#type')).not.toBeVisible();

  await page.locator('#visitorName').fill('Visita de hoy');
  const summary = page.getByRole('region', { name: /así quedará|your invitation/i });
  await expect(summary).toContainText('Visita de hoy');
  await expect(summary).toContainText(/11:59/);
  await expect(summary).toContainText(/una sola entrada|one entry/i);

  await page.getByRole('button', { name: /crear invitación|create invitation/i }).click();
  await expect.poll(() => submitted.length).toBe(1);
  expect(submitted[0]).toMatchObject({
    unitId: 'unit',
    type: 'SINGLE_USE',
    validFrom: '2026-09-10T12:00:00.000Z',
    validUntil: '2026-09-11T05:59:00.000Z',
  });
});

test('custom dates keep the community time zone shortcuts and reject an inverted window', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-09-10T12:00:00Z'));
  await mockSession(page, 'RESIDENT');
  await page.goto('/resident/invitations/new');
  await page.locator('label', { hasText: /otra fecha y hora|another date and time/i }).click();
  // Starts from the previously selected "today" window.
  await expect(page.locator('#validFrom')).toHaveValue('2026-09-10T06:00');
  await expect(page.locator('#validUntil')).toHaveValue('2026-09-10T23:59');
  await page.getByRole('button', { name: /desde ahora|from now/i }).click();
  await expect(page.locator('#validFrom')).toHaveValue('2026-09-10T06:00');
  await expect(page.locator('#validUntil')).toHaveValue('2026-09-10T08:00');
  await page.locator('#visitorName').fill('Visita');
  await page.locator('#validUntil').fill('2026-09-10T05:00');
  await page.getByRole('button', { name: /crear invitación|create invitation/i }).click();
  await expect(page.locator('form').getByRole('alert')).toContainText(
    /posterior al inicio|later than the start/i,
  );
});

test('the form offers only what community policy allows', async ({ page }) => {
  await mockSession(page, 'RESIDENT', async (route, path) => {
    if (path !== '/me/units') return false;
    await route.fulfill({
      json: [
        {
          ...unit,
          invitationPolicy: {
            ...unit.invitationPolicy,
            allowDayPass: false,
            allowRecurringAccess: false,
            allowResidentVehiclePlate: false,
          },
        },
      ],
    });
    return true;
  });
  await page.goto('/resident/invitations/new');
  await expect(page.locator('#visitorName')).toBeVisible();
  await expect(
    page.getByRole('button', { name: /crear un acceso recurrente|create recurring access/i }),
  ).toBeHidden();
  await page.getByText(/más opciones|more options/i).click();
  await expect(page.locator('#type option')).toHaveCount(1);
  await expect(page.locator('#vehiclePlate')).toHaveCount(0);
});

test('recurring access stays one tap away and a multi-home resident chooses the home', async ({
  page,
}) => {
  await mockSession(page, 'RESIDENT', async (route, path) => {
    if (path !== '/me/units') return false;
    await route.fulfill({
      json: [unit, { ...unit, unitId: 'unit-2', displayName: 'Casa 71', code: '71' }],
    });
    return true;
  });
  await page.goto('/resident/invitations/new');
  await expect(page.locator('#unitId')).toBeVisible();
  await page
    .getByRole('button', { name: /crear un acceso recurrente|create recurring access/i })
    .click();
  await expect(page.locator('#type')).toHaveValue('RECURRING');
  await expect(page.locator('#startTime')).toBeVisible();
  await expect(page.locator('#validFrom')).toBeVisible();
  await page
    .getByRole('button', { name: /volver a una visita normal|back to a regular visit/i })
    .click();
  await expect(page.locator('#startTime')).toHaveCount(0);
  await expect(page.getByRole('radio', { name: /^hoy$|^today$/i })).toBeChecked();
});

test('a visitor can retry a connection failure and enlarge the recovered QR', async ({ page }) => {
  let passServiceHealthy = false;
  await mockSession(page, 'RESIDENT', async (route, path) => {
    if (!path.startsWith('/access-passes/resolve/')) return false;
    await route.fulfill({
      status: passServiceHealthy ? 200 : 503,
      contentType: 'application/json',
      body: JSON.stringify(
        !passServiceHealthy
          ? { error: { code: 'INTERNAL_ERROR' } }
          : {
              state: 'VALID',
              organizationName: 'Comunidad de prueba',
              organizationTimezone: 'America/Managua',
              unitLabel: 'Casa 12',
              visitorName: 'Visita de prueba',
              validFrom: scan.pass.validFrom,
              validUntil: scan.pass.validUntil,
            },
      ),
    });
    return true;
  });
  await page.goto('/p/visitor-token');
  await expect(
    page.getByText(/no pudimos consultar tu pase|unable to check your pass/i),
  ).toBeVisible();
  passServiceHealthy = true;
  await page.getByRole('button', { name: /reintentar|try again/i }).click();
  await expect(page.getByText('Visita de prueba')).toBeVisible();
  await page.getByRole('button', { name: /ampliar código qr|enlarge qr code/i }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('dialog').locator('svg').last()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).not.toBeVisible();
});

for (const assignment of ['none', 'default-owner', 'cleared'] as const) {
  test(`resident creation preserves input on failure and reports email failure (${assignment})`, async ({
    page,
  }) => {
    const submissions: Record<string, unknown>[] = [];
    let residentServiceHealthy = false;
    await mockSession(page, 'ORGANIZATION_ADMIN', async (route, path) => {
      if (path === '/organizations/org/units') {
        await route.fulfill({
          json: {
            ...emptyList,
            data: [{ id: 'house-71', code: '71', displayName: 'Casa 71', status: 'ACTIVE' }],
          },
        });
        return true;
      }
      if (path === '/organizations/org/residents') {
        if (route.request().method() === 'POST') {
          submissions.push(route.request().postDataJSON());
          if (!residentServiceHealthy) {
            await route.fulfill({ status: 503, json: { error: { code: 'SERVICE_UNAVAILABLE' } } });
          } else {
            await route.fulfill({
              status: 201,
              json: {
                membership: { membershipId: 'new-resident' },
                activation: {
                  required: true,
                  deliveryStatus: 'FAILED',
                  deliveryError: 'EMAIL_TEST_SENDER_RESTRICTED',
                  activationUrl: 'https://app.example.test/activate?token=test-only',
                },
              },
            });
          }
        } else await route.fulfill({ json: emptyList });
        return true;
      }
      return false;
    });
    await page.goto('/admin/residents');
    await page.getByRole('button', { name: 'Agregar residente' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.locator('#resident-name').fill('Residente de prueba');
    await dialog.locator('#resident-email').fill('resident@example.test');
    if (assignment !== 'none') await dialog.locator('#resident-unit').selectOption('house-71');
    if (assignment === 'cleared') await dialog.locator('#resident-unit').selectOption('');
    await dialog.getByRole('button', { name: /^agregar$/i }).click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(dialog.locator('#resident-name')).toHaveValue('Residente de prueba');
    await expect(dialog.locator('#resident-email')).toHaveValue('resident@example.test');
    residentServiceHealthy = true;
    await dialog.getByRole('button', { name: /^agregar$/i }).click();
    await expect(dialog.getByRole('status')).toContainText('dominio verificado');
    await expect(
      dialog.getByText('https://app.example.test/activate?token=test-only'),
    ).toBeVisible();
    expect(submissions).toHaveLength(2);
    expect(submissions[1]).toEqual(submissions[0]);
    if (assignment === 'default-owner') {
      expect(submissions[0]).toMatchObject({ unitId: 'house-71', relationshipType: 'OWNER' });
    } else {
      expect(submissions[0]).not.toHaveProperty('unitId');
      expect(submissions[0]).not.toHaveProperty('relationshipType');
    }
  });
}

test('a visitor whose invitation fails to load can retry, and resident details are prefilled', async ({
  page,
}) => {
  let invitationServiceHealthy = false;
  await mockSession(page, 'RESIDENT', async (route, path) => {
    if (!path.startsWith('/invitations/resolve/')) return false;
    await route.fulfill(
      invitationServiceHealthy
        ? {
            json: {
              state: 'VALID',
              organizationName: 'Comunidad de prueba',
              organizationTimezone: 'America/Managua',
              unitLabel: 'Casa 12',
              type: 'SINGLE_USE',
              validFrom: scan.pass.validFrom,
              validUntil: scan.pass.validUntil,
              visitorName: 'Ana Visitante',
              vehiclePlate: 'M 123-456',
              visitorPhone: '+505 8123 4567',
              recurrence: null,
              registration: {
                requireVisitorDocument: true,
                requireVisitorDateOfBirth: false,
                requireVisitorPhone: true,
                allowVehiclePlate: true,
              },
            },
          }
        : { status: 503, json: { error: { code: 'INTERNAL_ERROR' } } },
    );
    return true;
  });
  await page.goto('/i/visitor-invitation-token');
  // A connection problem is not presented as an invalid link.
  await expect(
    page.getByText(/no pudimos abrir tu invitación|couldn't open your invitation/i),
  ).toBeVisible();
  await expect(page.getByText(/no es válido|invalid/i)).toHaveCount(0);
  invitationServiceHealthy = true;
  await page.getByRole('button', { name: /reintentar|try again/i }).click();
  await expect(page.locator('#fullName')).toHaveValue('Ana Visitante');
  await expect(page.locator('#phone')).toHaveValue('+505 8123 4567');
  await expect(page.locator('#vehiclePlate')).toHaveValue('M 123-456');
  // Still editable, and the privacy notice and consent remain mandatory.
  await page.locator('#fullName').fill('Ana María Visitante');
  await expect(page.locator('#fullName')).toHaveValue('Ana María Visitante');
  await expect(
    page.getByRole('button', { name: /completar registro|complete registration/i }),
  ).toBeDisabled();
});

test('admin navigation separates daily operations from community setup', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await mockSession(page, 'ORGANIZATION_ADMIN');
  await page.goto('/admin');
  const sidebar = page.getByRole('complementary').getByRole('navigation');
  const daily = sidebar.getByRole('group', { name: /operación diaria|daily operations/i });
  const setup = sidebar.getByRole('group', {
    name: /configuración de la comunidad|community setup/i,
  });
  await expect(daily.getByRole('link', { name: /historial de acceso|access log/i })).toBeVisible();
  await expect(setup.getByRole('link', { name: /residentes|residents/i })).toBeVisible();
  await expect(setup.getByRole('link', { name: /configuración|settings/i })).toBeVisible();
  await expect(daily.getByRole('link', { name: /residentes|residents/i })).toHaveCount(0);
});

test('residents get Invite in the phone tab bar and active passes on home', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockSession(page, 'RESIDENT');
  await page.goto('/resident');
  const tabs = page.locator('nav.fixed');
  await expect(
    tabs.getByRole('link', { name: /invitar visitante|invite a visitor/i }),
  ).toBeVisible();
  await expect(tabs.getByRole('link', { name: /vehículos|vehicles/i })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: /activos|active/i })).toBeVisible();
  await expect(
    page.getByRole('heading', { name: /llegadas recientes|recent arrivals/i }),
  ).toBeVisible();
});

test('the setup checklist reflects real configuration and links to each screen', async ({
  page,
}) => {
  let setup = {
    contactConfigured: true,
    activeGates: 1,
    activeUnits: 3,
    residentsLinked: 4,
    residentsActivated: 0,
    guardsAssigned: 0,
    invitationsCreated: 0,
  };
  await mockSession(page, 'ORGANIZATION_ADMIN', async (route, path) => {
    if (path !== '/organizations/org/dashboard') return false;
    await route.fulfill({ json: { ...summary, setup } });
    return true;
  });
  await page.goto('/admin');
  const checklist = page.getByRole('region', {
    name: /preparar la comunidad|set up your community/i,
  });
  await expect(checklist).toContainText(/3 de 5|3 of 5/);
  await expect(checklist).toContainText(/0 de 4|0 of 4/);
  await expect(
    checklist.getByRole('link', { name: /agregar residentes|add residents/i }),
  ).toHaveAttribute('href', '/admin/residents');
  await expect(
    checklist.getByRole('link', { name: /asignar guardias|assign guards/i }),
  ).toHaveAttribute('href', '/admin/guards');
  await expect(checklist.getByRole('link', { name: /agregar entrada|add a gate/i })).toHaveCount(0);

  // Once ready and used, the checklist steps aside.
  setup = { ...setup, residentsActivated: 2, guardsAssigned: 1, invitationsCreated: 1 };
  await page.getByRole('button', { name: /^actualizar$|^refresh$/i }).click();
  await expect(checklist).toHaveCount(0);
});

const basePreferences = {
  inAppEnabled: true,
  visitorRegistered: true,
  visitorEntered: true,
  visitorExited: true,
  whatsappEnabled: false,
  whatsappPhone: null,
  whatsappAvailable: false,
};

test('WhatsApp notices show as unavailable until the deployment configures them', async ({
  page,
}) => {
  await mockSession(page, 'RESIDENT', async (route, path) => {
    if (path !== '/me/notifications/preferences') return false;
    await route.fulfill({ json: basePreferences });
    return true;
  });
  await page.goto('/resident/notifications');
  await expect(
    page.getByText(/todavía no están disponibles|not available in your community/i),
  ).toBeVisible();
  await expect(page.locator('#whatsapp-phone')).toHaveCount(0);
});

test('a resident opts in to WhatsApp only with a number and explicit consent', async ({ page }) => {
  const patches: unknown[] = [];
  await mockSession(page, 'RESIDENT', async (route, path) => {
    if (path !== '/me/notifications/preferences') return false;
    if (route.request().method() === 'PATCH') {
      patches.push(route.request().postDataJSON());
      await route.fulfill({
        json: {
          ...basePreferences,
          whatsappAvailable: true,
          whatsappEnabled: true,
          whatsappPhone: '+50588881234',
        },
      });
    } else {
      await route.fulfill({ json: { ...basePreferences, whatsappAvailable: true } });
    }
    return true;
  });
  await page.goto('/resident/notifications');
  const enable = page.getByRole('button', {
    name: /activar avisos por whatsapp|turn on whatsapp/i,
  });
  await page.locator('#whatsapp-phone').fill('+505 8888 1234');
  await expect(enable).toBeDisabled();
  await page.getByRole('checkbox', { name: /acepto recibir mensajes|i agree to receive/i }).check();
  await enable.click();
  await expect(page.getByText(/activado para \+50588881234|on for \+50588881234/i)).toBeVisible();
  expect(patches).toEqual([
    { whatsappEnabled: true, whatsappPhone: '+505 8888 1234', whatsappConsent: true },
  ]);
});

test('a stopped import reports what committed and what was not processed', async ({ page }) => {
  await mockSession(page, 'ORGANIZATION_ADMIN', async (route, path) => {
    if (path !== '/organizations/org/residents/import') return false;
    await route.fulfill({
      json: {
        dryRun: false,
        stoppedAtLine: 3,
        totals: {
          rows: 3,
          unitsCreated: 1,
          residentsCreated: 1,
          residentsAdded: 0,
          linksCreated: 1,
          unchanged: 0,
          errors: 0,
          notProcessed: 2,
          activationsNeeded: 1,
          activationEmailsSent: 0,
          activationEmailsFailed: 1,
        },
        rows: [
          {
            line: 2,
            unitCode: '61',
            unitAction: 'CREATE',
            residentAction: 'CREATE',
            status: 'OK',
            activationEmail: 'FAILED',
          },
          {
            line: 3,
            unitCode: '62',
            unitAction: null,
            residentAction: null,
            status: 'ERROR',
            error: 'NOT_PROCESSED',
          },
          {
            line: 4,
            unitCode: '63',
            unitAction: null,
            residentAction: null,
            status: 'ERROR',
            error: 'NOT_PROCESSED',
          },
        ],
      },
    });
    return true;
  });
  await page.goto('/admin/residents/import');
  await page.locator('#import-file').setInputFiles({
    name: 'r.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('codigo_vivienda,nombre_vivienda\n61,Casa 61\n'),
  });
  await page.getByRole('button', { name: /revisar archivo|check file/i }).click();
  const region = page.getByRole('region', { name: /vista previa|preview/i });
  await expect(region.getByRole('alert')).toContainText(/se detuvo en la fila 3|stopped at row 3/i);
  await expect(region.getByText(/no se procesó|not processed:/i)).toHaveCount(2);
  await expect(
    region.getByText(/correo de activación no enviado|activation email not sent/i),
  ).toBeVisible();
});

test('the invitation form and its confirmation sit in one centered column on desktop, full width on a phone', async ({
  page,
}) => {
  await mockSession(page, 'RESIDENT', async (route, path) => {
    if (path !== '/me/invitations' || route.request().method() !== 'POST') return false;
    await route.fulfill({
      status: 201,
      json: {
        shareUrl: 'https://app.example.test/i/share-token',
        invitation: {
          id: 'inv-1',
          visitorName: 'Visita centrada',
          unitDisplayName: 'Casa 12',
          organizationTimezone: 'America/Managua',
          type: 'SINGLE_USE',
          status: 'PENDING_REGISTRATION',
          validFrom: '2026-09-10T12:00:00Z',
          validUntil: '2026-09-11T05:59:00Z',
          recurrence: null,
          accessPass: null,
        },
      },
    });
    return true;
  });
  const box = async (selector: string) => (await page.locator(selector).first().boundingBox())!;
  const noOverflow = () =>
    page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/resident/invitations/new');
  await expect(page.locator('#visitorName')).toBeVisible();
  const main = await box('main#portal-content');
  const form = await box('main#portal-content form');
  const heading = await box('main#portal-content h1');
  // Centered within the content area, at a readable width; heading aligned with the form.
  expect(Math.abs(form.x + form.width / 2 - (main.x + main.width / 2))).toBeLessThan(2);
  expect(form.width).toBeLessThanOrEqual(577);
  expect(form.width).toBeGreaterThan(500);
  expect(Math.abs(heading.x - form.x)).toBeLessThan(1);
  expect(await noOverflow()).toBe(true);

  await page.locator('#visitorName').fill('Visita centrada');
  await page.getByRole('button', { name: /crear invitación|create invitation/i }).click();
  await expect(page.getByText('Visita centrada').first()).toBeVisible();
  const card = await box('main#portal-content h1 + div');
  expect(Math.abs(card.x + card.width / 2 - (main.x + main.width / 2))).toBeLessThan(2);
  expect(card.width).toBeLessThanOrEqual(577);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/resident/invitations/new');
  await expect(page.locator('#visitorName')).toBeVisible();
  const phoneMain = await box('main#portal-content');
  const phoneForm = await box('main#portal-content form');
  // Fills the page width inside the usual 20px page padding.
  expect(Math.abs(phoneForm.width - (phoneMain.width - 40))).toBeLessThan(2);
  expect(await noOverflow()).toBe(true);
});

test('resident home shows the latest gate attempt on an active pass, and nothing when there is none', async ({
  page,
}) => {
  const invitation = (id: string, visitorName: string, latestAttempt?: unknown) => ({
    id,
    visitorName,
    unitDisplayName: 'Casa 12',
    organizationTimezone: 'America/Managua',
    type: 'SINGLE_USE',
    status: 'REGISTERED',
    validFrom: '2026-09-10T12:00:00Z',
    validUntil: '2099-09-11T05:59:00Z',
    recurrence: null,
    accessPass: {
      status: 'ACTIVE',
      lastEntryAt: null,
      ...(latestAttempt === undefined ? {} : { latestAttempt }),
    },
  });
  await mockSession(page, 'RESIDENT', async (route, path) => {
    if (path !== '/me/invitations') return false;
    await route.fulfill({
      json: {
        ...emptyList,
        data: [
          invitation('a', 'Visita denegada', {
            outcome: 'DENIED',
            occurredAt: '2026-09-10T21:15:00Z',
            reason: 'ID_NOT_PRESENTED',
          }),
          invitation('b', 'Visita sin intento', null),
          invitation('c', 'Visita de API anterior'), // field missing
        ],
        pagination: { page: 1, limit: 20, total: 3, totalPages: 1 },
      },
    });
    return true;
  });
  await page.goto('/resident');
  const denied = page.getByRole('link', { name: /visita denegada/i });
  await expect(denied).toContainText(/último intento en la entrada|latest gate attempt/i);
  // Community time: 21:15 UTC is 3:15 p. m. in Managua.
  await expect(denied).toContainText(/entrada denegada — no presentó documento — .*3:15/i);
  for (const name of [/visita sin intento/i, /visita de api anterior/i]) {
    const row = page.getByRole('link', { name });
    await expect(row).toBeVisible();
    await expect(row).not.toContainText(/último intento|latest gate attempt/i);
  }
});
