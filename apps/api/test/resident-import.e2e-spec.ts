import 'reflect-metadata';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { DevEmailNotificationProvider } from '../src/notifications/providers/dev-email-notification.provider.js';
import { EmailDeliveryError } from '../src/notifications/providers/email-notification-provider.interface.js';
import { createTestApp } from './utils/test-app.js';
import { resetDatabase } from './utils/reset-database.js';
import { resetRateLimits } from './utils/reset-rate-limits.js';
import { createUnit, createUser, createUserWithMembership } from './utils/fixtures.js';
import { accessTokenFor } from './utils/auth.js';

const HEADER = 'codigo_vivienda,nombre_vivienda,nombre_residente,correo_residente,relacion';

describe('Resident CSV import (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let email: DevEmailNotificationProvider;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    email = app.get(DevEmailNotificationProvider);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
    await resetRateLimits(app);
    email.reset();
  });

  async function adminOf() {
    const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
    return { organization, token: await accessTokenFor(app, user.email) };
  }

  function runImport(
    organizationId: string,
    token: string,
    csv: string,
    options: { dryRun?: boolean; sendActivationEmails?: boolean } = {},
  ) {
    return request(app.getHttpServer())
      .post(`/api/v1/organizations/${organizationId}/residents/import`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        csv,
        dryRun: options.dryRun ?? false,
        sendActivationEmails: options.sendActivationEmails ?? false,
      });
  }

  async function counts(organizationId: string) {
    return {
      units: await prisma.unit.count({ where: { organizationId } }),
      memberships: await prisma.organizationMembership.count({
        where: { organizationId, role: 'RESIDENT' },
      }),
      links: await prisma.residentUnitMembership.count({ where: { organizationId } }),
      tokens: await prisma.activationToken.count({ where: { membership: { organizationId } } }),
      users: await prisma.user.count(),
    };
  }

  const file = [
    HEADER,
    '12,Casa 12,Ana Pérez,ana@import.test,propietario',
    '12,Casa 12,Luis Pérez,luis@import.test,familiar',
    '14,Casa 14,Ana Pérez,ana@import.test,inquilino',
    '20,Casa 20,,,',
  ].join('\n');

  it('previews every row without writing anything', async () => {
    const { organization, token } = await adminOf();
    const before = await counts(organization.id);

    const response = await runImport(organization.id, token, file, { dryRun: true });

    expect(response.status).toBe(200);
    expect(response.body.dryRun).toBe(true);
    expect(
      response.body.rows.map((row: { unitAction: string; residentAction: string }) => [
        row.unitAction,
        row.residentAction,
      ]),
    ).toEqual([
      ['CREATE', 'CREATE'],
      ['EXISTS', 'CREATE'],
      ['CREATE', 'LINK'],
      ['CREATE', null],
    ]);
    expect(response.body.totals).toMatchObject({
      rows: 4,
      unitsCreated: 3,
      residentsCreated: 2,
      linksCreated: 3,
      activationsNeeded: 2,
      errors: 0,
    });
    expect(await counts(organization.id)).toEqual(before);
    expect(email.getCaptured()).toHaveLength(0);
  });

  it('applies the file through normal provisioning, emailing nobody unless asked', async () => {
    const { organization, token } = await adminOf();

    const response = await runImport(organization.id, token, file);

    expect(response.status).toBe(200);
    expect(response.body.totals).toMatchObject({
      unitsCreated: 3,
      residentsCreated: 2,
      linksCreated: 3,
      activationsNeeded: 2,
      activationEmailsSent: 0,
      errors: 0,
    });
    expect(await counts(organization.id)).toMatchObject({
      units: 3,
      memberships: 2,
      links: 3,
      tokens: 2,
    });
    const ana = await prisma.user.findUniqueOrThrow({
      where: { email: 'ana@import.test' },
      include: { residentUnitMemberships: { include: { unit: true } } },
    });
    expect(ana.passwordHash).toBeNull();
    expect(
      ana.residentUnitMemberships.map((link) => [link.unit.code, link.relationshipType]).sort(),
    ).toEqual([
      ['12', 'OWNER'],
      ['14', 'TENANT'],
    ]);
    // Activation links exist (and can be sent later) but no email went out.
    expect(email.getCaptured()).toHaveLength(0);
    const tokens = await prisma.activationToken.findMany({
      where: { membership: { organizationId: organization.id } },
    });
    expect(tokens.every((t) => t.deliveryStatus === 'PENDING')).toBe(true);
  });

  it('sends activation emails only when explicitly requested, one per new account', async () => {
    const { organization, token } = await adminOf();

    const response = await runImport(organization.id, token, file, { sendActivationEmails: true });

    expect(response.body.totals).toMatchObject({ activationsNeeded: 2, activationEmailsSent: 2 });
    expect(
      email
        .getCaptured()
        .map((m) => m.to)
        .sort(),
    ).toEqual(['ana@import.test', 'luis@import.test']);
  });

  it('is safe to retry: a second run changes nothing and sends nothing', async () => {
    const { organization, token } = await adminOf();
    await runImport(organization.id, token, file, { sendActivationEmails: true });
    const after = await counts(organization.id);
    email.reset();

    const retry = await runImport(organization.id, token, file, { sendActivationEmails: true });

    expect(retry.status).toBe(200);
    expect(retry.body.totals).toMatchObject({
      unitsCreated: 0,
      residentsCreated: 0,
      linksCreated: 0,
      unchanged: 4,
      errors: 0,
      activationEmailsSent: 0,
    });
    expect(await counts(organization.id)).toEqual(after);
    expect(email.getCaptured()).toHaveLength(0);
  });

  it('reports per-row errors and still applies the valid rows', async () => {
    const { organization, token } = await adminOf();
    const inactive = await createUnit(prisma, organization.id);
    await prisma.unit.update({ where: { id: inactive.id }, data: { status: 'INACTIVE' } });
    const { user: guard } = await createUserWithMembership(
      prisma,
      'SECURITY_GUARD',
      organization.id,
    );
    const pending = await createUser(prisma);
    await prisma.user.update({ where: { id: pending.id }, data: { passwordHash: null } });

    const response = await runImport(
      organization.id,
      token,
      [
        HEADER,
        '30,Casa 30,Bien,bien@import.test,',
        '31,Casa 31,Sin correo,,',
        '32,Casa 32,Correo malo,no-es-correo,',
        '33,Casa 33,Relación rara,rara@import.test,primo lejano',
        `${inactive.code},Casa inactiva,Alguien,alguien@import.test,`,
        `34,Casa 34,Guardia,${guard.email},`,
        `35,Casa 35,Pendiente,${pending.email},`,
        ',Sin código,,,',
        '30,Casa 30,Bien,bien@import.test,',
      ].join('\n'),
    );

    expect(response.status).toBe(200);
    expect(
      response.body.rows.map((row: { line: number; status: string; error?: string }) => [
        row.line,
        row.status,
        row.error ?? null,
      ]),
    ).toEqual([
      [2, 'OK', null],
      [3, 'ERROR', 'MISSING_RESIDENT_EMAIL'],
      [4, 'ERROR', 'INVALID_EMAIL'],
      [5, 'ERROR', 'INVALID_RELATIONSHIP'],
      [6, 'ERROR', 'UNIT_INACTIVE'],
      [7, 'ERROR', 'MEMBER_WITH_OTHER_ROLE'],
      [8, 'ERROR', 'ACCOUNT_PENDING_ELSEWHERE'],
      [9, 'ERROR', 'MISSING_UNIT_CODE'],
      [10, 'ERROR', 'DUPLICATE_ROW'],
    ]);
    expect(response.body.totals).toMatchObject({ residentsCreated: 1, errors: 8 });
    // Rows that failed before touching the home did not create one either.
    expect(
      await prisma.unit.count({ where: { organizationId: organization.id, code: '31' } }),
    ).toBe(0);
  });

  it('adds an existing, activated account from another community without a new activation', async () => {
    const { organization, token } = await adminOf();
    const existing = await createUser(prisma);

    const response = await runImport(
      organization.id,
      token,
      `${HEADER}\n40,Casa 40,Persona,${existing.email},\n`,
    );

    expect(response.body.rows[0]).toMatchObject({ residentAction: 'ADD', status: 'OK' });
    expect(response.body.totals).toMatchObject({ residentsAdded: 1, activationsNeeded: 0 });
    expect(await prisma.activationToken.count({ where: { userId: existing.id } })).toBe(0);
  });

  it('accepts English headers and semicolon-delimited files', async () => {
    const { organization, token } = await adminOf();
    const response = await runImport(
      organization.id,
      token,
      'unit_code;unit_name;resident_name;resident_email;relationship\n50;Casa 50, esquina;Eva;eva@import.test;owner\n',
    );
    expect(response.body.totals).toMatchObject({ unitsCreated: 1, residentsCreated: 1, errors: 0 });
    expect(
      await prisma.unit.findFirstOrThrow({ where: { organizationId: organization.id } }),
    ).toMatchObject({
      displayName: 'Casa 50, esquina',
    });
  });

  it('rejects malformed files as a whole, with a reason', async () => {
    const { organization, token } = await adminOf();
    expect(
      (await runImport(organization.id, token, 'nombre,correo\nAna,ana@x.test')).body.fileError,
    ).toBe('MISSING_COLUMNS');
    expect((await runImport(organization.id, token, `${HEADER}\n`)).body.fileError).toBe('NO_ROWS');
    const huge = [HEADER, ...Array.from({ length: 501 }, (_, i) => `${i},Casa ${i},,,`)].join('\n');
    expect((await runImport(organization.id, token, huge)).body.fileError).toBe('TOO_MANY_ROWS');
    expect(await prisma.unit.count({ where: { organizationId: organization.id } })).toBe(0);
  });

  it('is limited to the administrator’s own community', async () => {
    const { token } = await adminOf();
    const other = await adminOf();
    const { user: resident, organization: residentOrg } = await createUserWithMembership(
      prisma,
      'RESIDENT',
    );

    expect((await runImport(other.organization.id, token, file)).status).toBe(403);
    expect(
      (await runImport(residentOrg.id, await accessTokenFor(app, resident.email), file)).status,
    ).toBe(403);
    expect(await prisma.unit.count({ where: { organizationId: other.organization.id } })).toBe(0);
  });

  it('audits the import with counts only, no personal data', async () => {
    const { organization, token } = await adminOf();
    await runImport(organization.id, token, file);

    const event = await prisma.auditEvent.findFirstOrThrow({
      where: { action: 'RESIDENT_IMPORT_COMPLETED' },
    });
    expect(event.organizationId).toBe(organization.id);
    expect(event.metadata).toMatchObject({
      rows: 4,
      residentsCreated: 2,
      sendActivationEmails: false,
    });
    const serialized = JSON.stringify(event);
    expect(serialized).not.toContain('ana@import.test');
    expect(serialized).not.toContain('Pérez');
  });

  it('imports the downloadable template (apps/web/public) cleanly as-is', async () => {
    const { organization, token } = await adminOf();
    // Vitest runs from apps/api.
    const template = readFileSync(resolve('../web/public/plantilla-residentes.csv'), 'utf8');
    const preview = await runImport(organization.id, token, template, {
      dryRun: true,
    });
    expect(preview.body.totals).toMatchObject({ rows: 3, errors: 0 });
  });

  describe('failures and retries', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    const threeRows = [
      HEADER,
      '61,Casa 61,Uno,uno@import.test,',
      '62,Casa 62,Dos,dos@import.test,',
      '63,Casa 63,Tres,tres@import.test,',
    ].join('\n');

    /** Fails creating the given home code once, with the given database error. */
    function failHomeCreation(code: string, error: object) {
      const create = prisma.unit.create.bind(prisma.unit);
      let failed = false;
      vi.spyOn(prisma.unit, 'create').mockImplementation(((args: { data: { code: string } }) => {
        if (args.data.code === code && !failed) {
          failed = true;
          return Promise.reject(Object.assign(new Error('db'), error));
        }
        return create(args as never);
      }) as never);
    }

    const summarize = (body: { rows: { line: number; status: string; error?: string }[] }) =>
      body.rows.map((row) => [row.line, row.status, row.error ?? null]);

    it('reports a recoverable home failure on its row and keeps going; a re-run finishes only that', async () => {
      const { organization, token } = await adminOf();
      failHomeCreation('62', { code: 'P2000' });

      const first = await runImport(organization.id, token, threeRows);
      expect(first.status).toBe(200);
      expect(summarize(first.body)).toEqual([
        [2, 'OK', null],
        [3, 'ERROR', 'FAILED'],
        [4, 'OK', null],
      ]);
      expect(first.body.totals).toMatchObject({ unitsCreated: 2, residentsCreated: 2, errors: 1 });
      expect(first.body.stoppedAtLine).toBeUndefined();
      vi.restoreAllMocks();

      const retry = await runImport(organization.id, token, threeRows);
      expect(summarize(retry.body)).toEqual([
        [2, 'UNCHANGED', null],
        [3, 'OK', null],
        [4, 'UNCHANGED', null],
      ]);
      expect(retry.body.totals).toMatchObject({ unitsCreated: 1, residentsCreated: 1, errors: 0 });
      expect(await counts(organization.id)).toMatchObject({
        units: 3,
        memberships: 3,
        links: 3,
        tokens: 3,
      });
    });

    it('stops honestly on a systemic failure, reporting what committed and what was not attempted', async () => {
      const { organization, token } = await adminOf();
      failHomeCreation('62', { code: 'P1001' }); // database unreachable

      const first = await runImport(organization.id, token, threeRows);
      expect(first.status).toBe(200);
      expect(first.body.stoppedAtLine).toBe(3);
      expect(summarize(first.body)).toEqual([
        [2, 'OK', null],
        [3, 'ERROR', 'NOT_PROCESSED'],
        [4, 'ERROR', 'NOT_PROCESSED'],
      ]);
      expect(first.body.totals).toMatchObject({
        unitsCreated: 1,
        residentsCreated: 1,
        notProcessed: 2,
        errors: 0,
      });
      expect(await counts(organization.id)).toMatchObject({ units: 1, memberships: 1 });
      vi.restoreAllMocks();

      const retry = await runImport(organization.id, token, threeRows);
      expect(retry.body.totals).toMatchObject({
        unitsCreated: 2,
        residentsCreated: 2,
        unchanged: 1,
        errors: 0,
      });
      expect(await counts(organization.id)).toMatchObject({
        units: 3,
        memberships: 3,
        links: 3,
        tokens: 3,
      });
    });

    it('two concurrent identical imports create everything exactly once', async () => {
      const { organization, token } = await adminOf();

      const responses = await Promise.all([
        runImport(organization.id, token, file, { sendActivationEmails: true }),
        runImport(organization.id, token, file, { sendActivationEmails: true }),
      ]);

      for (const response of responses) expect(response.status).toBe(200);
      const errors = responses.flatMap((r) =>
        (r.body.rows as { error?: string }[]).filter((row) => row.error).map((row) => row.error),
      );
      // Losing a race is reported as "changed during import" at worst, never as a duplicate.
      expect(errors.every((error) => error === 'CHANGED_DURING_IMPORT')).toBe(true);
      expect(responses.reduce((sum, r) => sum + r.body.totals.unitsCreated, 0)).toBe(3);
      expect(responses.reduce((sum, r) => sum + r.body.totals.residentsCreated, 0)).toBe(2);
      expect(await counts(organization.id)).toMatchObject({
        units: 3,
        memberships: 2,
        links: 3,
        tokens: 2,
      });
      expect(
        email
          .getCaptured()
          .map((m) => m.to)
          .sort(),
      ).toEqual(['ana@import.test', 'luis@import.test']);

      const settledRun = await runImport(organization.id, token, file, {
        sendActivationEmails: true,
      });
      expect(settledRun.body.totals).toMatchObject({ unchanged: 4, errors: 0 });
    });

    it('reports a failed activation email per row, never re-sends it on re-import, and allows a resend', async () => {
      const { organization, token } = await adminOf();
      vi.spyOn(email, 'send').mockRejectedValueOnce(new EmailDeliveryError('EMAIL_PROVIDER_DOWN'));
      const oneResident = `${HEADER}\n70,Casa 70,Correo,correo@import.test,\n`;

      const first = await runImport(organization.id, token, oneResident, {
        sendActivationEmails: true,
      });
      expect(first.body.rows[0]).toMatchObject({ status: 'OK', activationEmail: 'FAILED' });
      expect(first.body.totals).toMatchObject({
        activationEmailsFailed: 1,
        activationEmailsSent: 0,
      });
      vi.restoreAllMocks();
      email.reset();

      const retry = await runImport(organization.id, token, oneResident, {
        sendActivationEmails: true,
      });
      expect(retry.body.rows[0]).toMatchObject({ status: 'UNCHANGED' });
      expect(email.getCaptured()).toHaveLength(0);

      const membership = await prisma.organizationMembership.findFirstOrThrow({
        where: { organizationId: organization.id, user: { email: 'correo@import.test' } },
      });
      const resend = await request(app.getHttpServer())
        .post(
          `/api/v1/organizations/${organization.id}/residents/${membership.id}/resend-activation`,
        )
        .set('Authorization', `Bearer ${token}`);
      expect(resend.status).toBe(201);
      expect(email.getCaptured().map((m) => m.to)).toEqual(['correo@import.test']);
    });

    it('re-checks a home created concurrently as inactive instead of counting it as new', async () => {
      const { organization, token } = await adminOf();
      const create = prisma.unit.create.bind(prisma.unit);
      vi.spyOn(prisma.unit, 'create').mockImplementationOnce((async (args: {
        data: { organizationId: string; code: string; displayName: string };
      }) => {
        // Someone else creates (and deactivates) the same home first.
        await create({ data: { ...args.data, status: 'INACTIVE' } } as never);
        throw Object.assign(new Error('unique'), { code: 'P2002' });
      }) as never);

      const response = await runImport(
        organization.id,
        token,
        `${HEADER}\n80,Casa 80,Ana,ana80@import.test,\n`,
      );

      expect(response.body.rows[0]).toMatchObject({ status: 'ERROR', error: 'UNIT_INACTIVE' });
      expect(response.body.totals).toMatchObject({ unitsCreated: 0, residentsCreated: 0 });
      expect(await prisma.user.count({ where: { email: 'ana80@import.test' } })).toBe(0);
    });
  });
});
