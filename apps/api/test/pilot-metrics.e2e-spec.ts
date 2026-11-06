import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { createTestApp } from './utils/test-app.js';
import { resetDatabase } from './utils/reset-database.js';
import { resetRateLimits } from './utils/reset-rate-limits.js';
import { createInvitation, createUser, setupGateAndPass } from './utils/fixtures.js';
import { accessTokenFor } from './utils/auth.js';

describe('Pilot metrics (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
    await resetRateLimits(app);
  });

  it('aggregates one community’s pilot measurements without personal data', async () => {
    const { organization, unit, resident, gate, guardUser, rawToken, invitation } =
      await setupGateAndPass(prisma, { maxUses: null });
    const guardToken = await accessTokenFor(app, guardUser.email);
    const confirm = (identityCheck: string) =>
      request(app.getHttpServer())
        .post(`/api/v1/security/gates/${gate.id}/entries`)
        .set('Authorization', `Bearer ${guardToken}`)
        .send({ token: rawToken, identityCheck, idempotencyKey: randomUUID() });

    // setupGateAndPass's invitation is registered 30 minutes after creation.
    await prisma.invitation.update({
      where: { id: invitation.id },
      data: {
        createdAt: new Date(Date.now() - 60 * 60_000),
        registeredAt: new Date(Date.now() - 30 * 60_000),
      },
    });
    // An invitation nobody registered before it expired, and a revoked one.
    await createInvitation(prisma, organization.id, unit.id, resident.id, {
      validFrom: new Date(Date.now() - 3 * 60 * 60_000),
      validUntil: new Date(Date.now() - 60 * 60_000),
    });
    await createInvitation(prisma, organization.id, unit.id, resident.id, {
      revokedAt: new Date(),
      status: 'REVOKED',
    });
    expect((await confirm('MATCHED')).body.decision).toBe('AUTHORIZED');
    expect((await confirm('MISMATCH')).body.decision).toBe('DENIED');
    await prisma.notification.createMany({
      data: [
        {
          organizationId: organization.id,
          recipientUserId: resident.id,
          type: 'VISITOR_ENTERED',
          channel: 'WHATSAPP',
          status: 'ACCEPTED',
          templateKey: 'visitor_entered',
          payload: {},
        },
        {
          organizationId: organization.id,
          recipientUserId: resident.id,
          type: 'VISITOR_ENTERED',
          channel: 'WHATSAPP',
          status: 'FAILED',
          failureCode: 'META_131026',
          templateKey: 'visitor_entered',
          payload: {},
        },
      ],
    });
    await prisma.auditEvent.create({
      data: {
        organizationId: organization.id,
        actorType: 'USER',
        action: 'RESIDENT_IMPORT_COMPLETED',
        metadata: { rows: 10, errors: 3 },
      },
    });

    const superAdmin = await createUser(prisma, { platformRole: 'PLATFORM_SUPER_ADMIN' });
    const response = await request(app.getHttpServer())
      .get(`/api/v1/platform/organizations/${organization.id}/metrics?days=7`)
      .set('Authorization', `Bearer ${await accessTokenFor(app, superAdmin.email)}`);

    expect(response.status).toBe(200);
    expect(response.body.invitations).toMatchObject({
      created: 3,
      registered: 1,
      revoked: 1,
      expiredUnregistered: 1,
      medianMinutesToRegister: 30,
    });
    expect(response.body.entries).toMatchObject({
      confirmed: 1,
      denied: 1,
      deniedByReason: { IDENTITY_MISMATCH: 1 },
    });
    expect(response.body.notifications).toMatchObject({
      inApp: 1,
      whatsappAccepted: 1,
      whatsappUnknown: 0,
      whatsappFailed: 1,
      whatsappFailedByCode: { META_131026: 1 },
    });
    expect(response.body.support).toMatchObject({ importsRun: 1, importRowErrors: 3 });
    const serialized = JSON.stringify(response.body);
    expect(serialized).not.toContain(resident.email);
    expect(serialized).not.toContain('Test Visitor');
  });

  it('is only available to the platform super admin', async () => {
    const { organization, resident } = await setupGateAndPass(prisma);
    const response = await request(app.getHttpServer())
      .get(`/api/v1/platform/organizations/${organization.id}/metrics`)
      .set('Authorization', `Bearer ${await accessTokenFor(app, resident.email)}`);
    expect(response.status).toBe(403);
  });
});
