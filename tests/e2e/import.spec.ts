import { expect, test } from '@playwright/test';
import { fixtureFor, login } from './fixtures';

test('an admin previews, imports, and safely re-imports homes and residents from CSV', async ({
  page,
}, testInfo) => {
  const run = Date.now();
  const csv = [
    'codigo_vivienda,nombre_vivienda,nombre_residente,correo_residente,relacion',
    `I${run},Casa importada,Residente Importado,import-${run}@e2e.acceso.test,propietario`,
    `I${run},Casa importada,Correo malo,no-es-correo,`,
  ].join('\n');
  const upload = { name: 'residentes.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) };

  await login(page, fixtureFor(testInfo).adminEmail, /\/admin$/);
  await page.goto('/admin/residents');
  await page.getByRole('link', { name: /importar csv|import csv/i }).click();
  await expect(page).toHaveURL(/\/admin\/residents\/import$/);

  await page.locator('#import-file').setInputFiles(upload);
  await page.getByRole('button', { name: /revisar archivo|check file/i }).click();
  const summary = page.getByRole('region', { name: /vista previa|preview/i });
  await expect(summary).toContainText(/todavía no se guardó nada|nothing has been saved/i);
  await expect(summary.getByRole('row')).toHaveCount(3);
  await expect(summary).toContainText(/el correo no es válido|email is not valid/i);

  // Activation message delivery is opt-in and off by default.
  await expect(
    page.getByRole('checkbox', {
      name: /preparar mensajes de activación|prepare activation messages/i,
    }),
  ).not.toBeChecked();
  await page.getByRole('button', { name: /^importar$|^import$/i }).click();
  const result = page.getByRole('region', { name: /importación terminada|import finished/i });
  await expect(result).toBeVisible();
  await expect(result.getByRole('status')).toContainText(
    /esperan su enlace|waiting for their activation/i,
  );

  // Retrying the same file creates nothing new.
  await page.locator('#import-file').setInputFiles(upload);
  await page.getByRole('button', { name: /revisar archivo|check file/i }).click();
  await expect(summary.getByRole('row').nth(1)).toContainText(/sin cambios|unchanged/i);

  await page.goto('/admin/residents');
  await expect(page.getByText(`import-${run}@e2e.acceso.test`)).toBeVisible();
});
