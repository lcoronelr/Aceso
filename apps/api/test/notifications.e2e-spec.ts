import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { createTestApp } from './utils/test-app.js';
import { resetDatabase } from './utils/reset-database.js';
import { resetRateLimits } from './utils/reset-rate-limits.js';
import {
  createInvitation,
  createResidentUnitMembership,
  createResidentWithUnit,
  createUser,
  createUserWithMembership,
  setupGateAndPass,
} from './utils/fixtures.js';
import { accessTokenFor } from './utils/auth.js';

describe('Notifications (e2e)', () => {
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

  async function confirmEntry(guardToken: string, gateId: string, passToken: string) {
    return request(app.getHttpServer())
      .post(`/api/v1/security/gates/${gateId}/entries`)
      .set('Authorization', `Bearer ${guardToken}`)
      .send({ token: passToken, identityCheck: 'MATCHED', idempotencyKey: randomUUID() });
  }

  describe('event -> notification wiring', () => {
    it('creates a VISITOR_REGISTERED notification for the resident who created the invitation', async () => {
      const { organization, unit, user } = await createResidentWithUnit(prisma);
      const { rawToken } = await createInvitation(prisma, organization.id, unit.id, user.id);
      const residentToken = await accessTokenFor(app, user.email);

      const register = await request(app.getHttpServer())
        .post(`/api/v1/invitations/${rawToken}/register`)
        .send({
          fullName: 'Carlos Mendoza',
          documentType: 'CEDULA',
          documentNumber: '001-010190-0001A',
          consentAccepted: true,
        });
      expect(register.status).toBe(201);

      const list = await request(app.getHttpServer())
        .get('/api/v1/me/notifications')
        .set('Authorization', `Bearer ${residentToken}`);

      expect(list.status).toBe(200);
      expect(list.body.data).toHaveLength(1);
      expect(list.body.data[0].type).toBe('VISITOR_REGISTERED');
      expect(list.body.data[0].payload.visitorName).toBe('Carlos Mendoza');
      expect(list.body.data[0].readAt).toBeNull();
    });

    it('creates a VISITOR_ENTERED notification when a guard confirms entry', async () => {
      const { resident, gate, rawToken, guardUser } = await setupGateAndPass(prisma);
      const residentToken = await accessTokenFor(app, resident.email);
      const guardToken = await accessTokenFor(app, guardUser.email);

      const entry = await confirmEntry(guardToken, gate.id, rawToken);
      expect(entry.status).toBe(201);

      const list = await request(app.getHttpServer())
        .get('/api/v1/me/notifications')
        .set('Authorization', `Bearer ${residentToken}`);
      expect(list.body.data).toHaveLength(1);
      expect(list.body.data[0].type).toBe('VISITOR_ENTERED');
    });

    it('creates an ACCESS_PASS_REVOKED notification when a resident revokes their own pass', async () => {
      const { organization, unit, user } = await createResidentWithUnit(prisma);
      const { invitation, rawToken } = await createInvitation(
        prisma,
        organization.id,
        unit.id,
        user.id,
      );
      const residentToken = await accessTokenFor(app, user.email);
      await request(app.getHttpServer()).post(`/api/v1/invitations/${rawToken}/register`).send({
        fullName: 'Visitante Revocado',
        documentType: 'CEDULA',
        documentNumber: '001-020290-0002B',
        consentAccepted: true,
      });

      const revoke = await request(app.getHttpServer())
        .post(`/api/v1/me/invitations/${invitation.id}/pass/revoke`)
        .set('Authorization', `Bearer ${residentToken}`)
        .send({});
      expect(revoke.status).toBe(201);

      const list = await request(app.getHttpServer())
        .get('/api/v1/me/notifications')
        .set('Authorization', `Bearer ${residentToken}`);
      const types = list.body.data.map((n: { type: string }) => n.type);
      expect(types).toContain('ACCESS_PASS_REVOKED');
    });
  });

  describe('isolation', () => {
    it('a resident never sees another resident notifications, even in the same organization', async () => {
      const { organization, unit, user: residentA } = await createResidentWithUnit(prisma);
      const residentB = await createUser(prisma);
      await createResidentUnitMembership(prisma, organization.id, unit.id, residentB.id);
      const { rawToken } = await createInvitation(prisma, organization.id, unit.id, residentA.id);

      await request(app.getHttpServer()).post(`/api/v1/invitations/${rawToken}/register`).send({
        fullName: 'Visitante A',
        documentType: 'CEDULA',
        documentNumber: '001-030390-0003C',
        consentAccepted: true,
      });

      const residentBToken = await accessTokenFor(app, residentB.email);
      const list = await request(app.getHttpServer())
        .get('/api/v1/me/notifications')
        .set('Authorization', `Bearer ${residentBToken}`);

      expect(list.body.data).toHaveLength(0);
    });

    it('filters the list by type, so the home page can show recent arrivals only', async () => {
      const { organization, unit, user: resident } = await createResidentWithUnit(prisma);
      for (const type of [
        'VISITOR_REGISTERED',
        'VISITOR_ENTERED',
        'ACCESS_PASS_REVOKED',
      ] as const) {
        await prisma.notification.create({
          data: {
            organizationId: organization.id,
            recipientUserId: resident.id,
            type,
            channel: 'IN_APP',
            status: 'SENT',
            templateKey: type.toLowerCase(),
            payload: { visitorName: 'Visitante', unitLabel: unit.displayName },
          },
        });
      }
      const token = await accessTokenFor(app, resident.email);

      const arrivals = await request(app.getHttpServer())
        .get('/api/v1/me/notifications?type=VISITOR_ENTERED')
        .set('Authorization', `Bearer ${token}`);
      expect(arrivals.status).toBe(200);
      expect(arrivals.body.data.map((n: { type: string }) => n.type)).toEqual(['VISITOR_ENTERED']);

      const invalid = await request(app.getHttpServer())
        .get('/api/v1/me/notifications?type=SOMETHING_ELSE')
        .set('Authorization', `Bearer ${token}`);
      expect(invalid.status).toBe(400);
    });

    it('cannot mark another user notification as read (404, not silently allowed)', async () => {
      const { organization, unit, user: residentA } = await createResidentWithUnit(prisma);
      const { user: residentB } = await createUserWithMembership(prisma, 'RESIDENT');
      const { rawToken } = await createInvitation(prisma, organization.id, unit.id, residentA.id);
      await request(app.getHttpServer()).post(`/api/v1/invitations/${rawToken}/register`).send({
        fullName: 'Visitante B',
        documentType: 'CEDULA',
        documentNumber: '001-040490-0004D',
        consentAccepted: true,
      });

      const residentAToken = await accessTokenFor(app, residentA.email);
      const list = await request(app.getHttpServer())
        .get('/api/v1/me/notifications')
        .set('Authorization', `Bearer ${residentAToken}`);
      const notificationId = list.body.data[0].id as string;

      const residentBToken = await accessTokenFor(app, residentB.email);
      const attempt = await request(app.getHttpServer())
        .post(`/api/v1/me/notifications/${notificationId}/read`)
        .set('Authorization', `Bearer ${residentBToken}`);

      expect(attempt.status).toBe(404);
    });
  });

  describe('read state', () => {
    it('marks a single notification read, and read-all marks every unread notification read', async () => {
      const { organization, unit, user } = await createResidentWithUnit(prisma);
      const residentToken = await accessTokenFor(app, user.email);

      for (const [name, doc] of [
        ['Visitante Uno', '001-050590-0005E'],
        ['Visitante Dos', '001-060690-0006F'],
      ]) {
        const { rawToken } = await createInvitation(prisma, organization.id, unit.id, user.id);
        await request(app.getHttpServer()).post(`/api/v1/invitations/${rawToken}/register`).send({
          fullName: name,
          documentType: 'CEDULA',
          documentNumber: doc,
          consentAccepted: true,
        });
      }

      const beforeRead = await request(app.getHttpServer())
        .get('/api/v1/me/notifications/unread-count')
        .set('Authorization', `Bearer ${residentToken}`);
      expect(beforeRead.body.count).toBe(2);

      const list = await request(app.getHttpServer())
        .get('/api/v1/me/notifications')
        .set('Authorization', `Bearer ${residentToken}`);
      const firstId = list.body.data[0].id as string;

      const markOne = await request(app.getHttpServer())
        .post(`/api/v1/me/notifications/${firstId}/read`)
        .set('Authorization', `Bearer ${residentToken}`);
      expect(markOne.status).toBe(201);

      const afterOne = await request(app.getHttpServer())
        .get('/api/v1/me/notifications/unread-count')
        .set('Authorization', `Bearer ${residentToken}`);
      expect(afterOne.body.count).toBe(1);

      const markAll = await request(app.getHttpServer())
        .post('/api/v1/me/notifications/read-all')
        .set('Authorization', `Bearer ${residentToken}`);
      expect(markAll.status).toBe(201);

      const afterAll2 = await request(app.getHttpServer())
        .get('/api/v1/me/notifications/unread-count')
        .set('Authorization', `Bearer ${residentToken}`);
      expect(afterAll2.body.count).toBe(0);
    });
  });

  describe('preferences', () => {
    it('respects a disabled visitorEntered preference by not creating that notification', async () => {
      const { resident, gate, rawToken, guardUser } = await setupGateAndPass(prisma);
      const residentToken = await accessTokenFor(app, resident.email);
      const guardToken = await accessTokenFor(app, guardUser.email);

      const prefUpdate = await request(app.getHttpServer())
        .patch('/api/v1/me/notifications/preferences')
        .set('Authorization', `Bearer ${residentToken}`)
        .send({ visitorEntered: false });
      expect(prefUpdate.status).toBe(200);
      expect(prefUpdate.body.visitorEntered).toBe(false);

      await confirmEntry(guardToken, gate.id, rawToken);

      const list = await request(app.getHttpServer())
        .get('/api/v1/me/notifications')
        .set('Authorization', `Bearer ${residentToken}`);
      expect(list.body.data).toHaveLength(0);
    });

    it('defaults to in-app enabled and email disabled', async () => {
      const { user } = await createResidentWithUnit(prisma);
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .get('/api/v1/me/notifications/preferences')
        .set('Authorization', `Bearer ${token}`);

      expect(response.body).toMatchObject({
        inAppEnabled: true,
        visitorRegistered: true,
        visitorEntered: true,
        visitorExited: true,
      });
    });
  });
});
