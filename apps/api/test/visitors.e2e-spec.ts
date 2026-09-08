import 'reflect-metadata';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { createTestApp } from './utils/test-app.js';
import { resetDatabase } from './utils/reset-database.js';
import { resetRateLimits } from './utils/reset-rate-limits.js';
import {
  createOrganization,
  createUserWithMembership,
  createVisitor,
  setupGateAndPass,
} from './utils/fixtures.js';
import { accessTokenFor } from './utils/auth.js';

describe('Visitors (e2e)', () => {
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

  it("lists an organization's visitors", async () => {
    const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
    const token = await accessTokenFor(app, user.email);
    await createVisitor(prisma, organization.id, { fullName: 'Ana Visitante' });

    const response = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${organization.id}/visitors`)
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body.data).toHaveLength(1);
    expect(response.body.data[0]).toMatchObject({ fullName: 'Ana Visitante', status: 'ACTIVE' });
  });

  it('rejects a non-admin from listing visitors', async () => {
    const { user, organization } = await createUserWithMembership(prisma, 'RESIDENT');
    const token = await accessTokenFor(app, user.email);

    const response = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${organization.id}/visitors`)
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(403);
  });

  it("never returns another organization's visitor", async () => {
    const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
    const token = await accessTokenFor(app, user.email);
    const otherOrg = await createOrganization(prisma, 'Other Org');
    const otherVisitor = await createVisitor(prisma, otherOrg.id);

    const response = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${organization.id}/visitors/${otherVisitor.id}`)
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(404);
  });

  describe('block / unblock', () => {
    it('blocks a visitor and audits the change', async () => {
      const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
      const token = await accessTokenFor(app, user.email);
      const visitor = await createVisitor(prisma, organization.id);

      const response = await request(app.getHttpServer())
        .patch(`/api/v1/organizations/${organization.id}/visitors/${visitor.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ status: 'BLOCKED' });

      expect(response.status).toBe(200);
      expect(response.body.status).toBe('BLOCKED');

      const auditEvent = await prisma.auditEvent.findFirst({
        where: {
          organizationId: organization.id,
          targetId: visitor.id,
          action: 'VISITOR_STATUS_UPDATED',
        },
      });
      expect(auditEvent).toBeTruthy();
      expect(auditEvent?.metadata).toMatchObject({ status: 'BLOCKED' });
    });

    it('unblocks a previously blocked visitor', async () => {
      const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
      const token = await accessTokenFor(app, user.email);
      const visitor = await prisma.visitor.create({
        data: { organizationId: organization.id, fullName: 'Blocked Visitor', status: 'BLOCKED' },
      });

      const response = await request(app.getHttpServer())
        .patch(`/api/v1/organizations/${organization.id}/visitors/${visitor.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ status: 'ACTIVE' });

      expect(response.status).toBe(200);
      expect(response.body.status).toBe('ACTIVE');
    });

    it("rejects a non-admin's attempt to block a visitor", async () => {
      const { user, organization } = await createUserWithMembership(prisma, 'RESIDENT');
      const token = await accessTokenFor(app, user.email);
      const visitor = await createVisitor(prisma, organization.id);

      const response = await request(app.getHttpServer())
        .patch(`/api/v1/organizations/${organization.id}/visitors/${visitor.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ status: 'BLOCKED' });

      expect(response.status).toBe(403);
    });

    it('404s when blocking a visitor id that belongs to a different organization', async () => {
      const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
      const token = await accessTokenFor(app, user.email);
      const otherOrg = await createOrganization(prisma, 'Other Org');
      const otherVisitor = await createVisitor(prisma, otherOrg.id);

      const response = await request(app.getHttpServer())
        .patch(`/api/v1/organizations/${organization.id}/visitors/${otherVisitor.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ status: 'BLOCKED' });

      expect(response.status).toBe(404);

      const unchanged = await prisma.visitor.findUniqueOrThrow({ where: { id: otherVisitor.id } });
      expect(unchanged.status).toBe('ACTIVE');
    });
  });

  describe('end-to-end: a blocked visitor is denied at the gate', () => {
    it('scan reports DENIED/VISITOR_BLOCKED once the admin blocks the visitor, even with an otherwise-valid pass', async () => {
      const { organization, rawToken, gate, guardUser, visitor } = await setupGateAndPass(prisma);
      const { user: admin } = await createUserWithMembership(
        prisma,
        'ORGANIZATION_ADMIN',
        organization.id,
      );
      const adminToken = await accessTokenFor(app, admin.email);
      const guardToken = await accessTokenFor(app, guardUser.email);

      const scanBefore = await request(app.getHttpServer())
        .post(`/api/v1/security/gates/${gate.id}/scan`)
        .set('Authorization', `Bearer ${guardToken}`)
        .send({ token: rawToken });
      expect(scanBefore.body.decision).toBe('AUTHORIZED');

      const blockResponse = await request(app.getHttpServer())
        .patch(`/api/v1/organizations/${organization.id}/visitors/${visitor.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'BLOCKED' });
      expect(blockResponse.status).toBe(200);

      const scanAfter = await request(app.getHttpServer())
        .post(`/api/v1/security/gates/${gate.id}/scan`)
        .set('Authorization', `Bearer ${guardToken}`)
        .send({ token: rawToken });

      expect(scanAfter.body.decision).toBe('DENIED');
      expect(scanAfter.body.reason).toBe('VISITOR_BLOCKED');
    });
  });
});
