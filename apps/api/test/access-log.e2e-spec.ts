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
  createResidentWithUnit,
  createUserWithMembership,
  setupGateAndPass,
} from './utils/fixtures.js';
import { accessTokenFor } from './utils/auth.js';

describe('Admin access log (e2e)', () => {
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

  async function confirmEntry(token: string, gateId: string, passToken: string) {
    return request(app.getHttpServer())
      .post(`/api/v1/security/gates/${gateId}/entries`)
      .set('Authorization', `Bearer ${token}`)
      .send({ token: passToken, identityCheck: 'MATCHED', idempotencyKey: randomUUID() });
  }

  describe('list', () => {
    it('an org admin sees the tenant access log, most recent first', async () => {
      const { organization, rawToken, gate, guardUser, visitor } = await setupGateAndPass(prisma);
      const guardToken = await accessTokenFor(app, guardUser.email);
      await confirmEntry(guardToken, gate.id, rawToken);

      const { user: admin } = await createUserWithMembership(
        prisma,
        'ORGANIZATION_ADMIN',
        organization.id,
      );
      const adminToken = await accessTokenFor(app, admin.email);

      const response = await request(app.getHttpServer())
        .get(`/api/v1/organizations/${organization.id}/access`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(response.status).toBe(200);
      expect(response.body.data).toHaveLength(1);
      expect(response.body.data[0].eventType).toBe('ENTRY');
      expect(response.body.data[0].visitorName).toBe(visitor.fullName);
      expect(response.body.data[0].guardName).toBe(guardUser.fullName);
    });

    it('never exposes a visitor document number', async () => {
      const { organization, rawToken, gate, guardUser } = await setupGateAndPass(prisma);
      const guardToken = await accessTokenFor(app, guardUser.email);
      await confirmEntry(guardToken, gate.id, rawToken);

      const { user: admin } = await createUserWithMembership(
        prisma,
        'ORGANIZATION_ADMIN',
        organization.id,
      );
      const adminToken = await accessTokenFor(app, admin.email);

      const response = await request(app.getHttpServer())
        .get(`/api/v1/organizations/${organization.id}/access`)
        .set('Authorization', `Bearer ${adminToken}`);

      const body = JSON.stringify(response.body);
      expect(body).not.toMatch(/document/i);
    });

    it('filters by eventType and gateId', async () => {
      const { organization, rawToken, gate, guardUser } = await setupGateAndPass(prisma);
      const guardToken = await accessTokenFor(app, guardUser.email);
      await confirmEntry(guardToken, gate.id, rawToken);

      const { user: admin } = await createUserWithMembership(
        prisma,
        'ORGANIZATION_ADMIN',
        organization.id,
      );
      const adminToken = await accessTokenFor(app, admin.email);

      const matching = await request(app.getHttpServer())
        .get(`/api/v1/organizations/${organization.id}/access?eventType=ENTRY&gateId=${gate.id}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(matching.body.data).toHaveLength(1);

      const nonMatching = await request(app.getHttpServer())
        .get(`/api/v1/organizations/${organization.id}/access?eventType=EXIT`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(nonMatching.body.data).toHaveLength(0);
    });

    it('is tenant-isolated: an admin only sees their own organization', async () => {
      const { organization, rawToken, gate, guardUser } = await setupGateAndPass(prisma);
      const guardToken = await accessTokenFor(app, guardUser.email);
      await confirmEntry(guardToken, gate.id, rawToken);

      const { user: otherAdmin } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
      const otherAdminToken = await accessTokenFor(app, otherAdmin.email);

      const response = await request(app.getHttpServer())
        .get(`/api/v1/organizations/${organization.id}/access`)
        .set('Authorization', `Bearer ${otherAdminToken}`);

      expect(response.status).toBe(403);
    });

    it('rejects a resident and a guard, admin-only', async () => {
      const { organization, resident, guardUser } = await setupGateAndPass(prisma);
      const residentToken = await accessTokenFor(app, resident.email);
      const guardToken = await accessTokenFor(app, guardUser.email);

      const asResident = await request(app.getHttpServer())
        .get(`/api/v1/organizations/${organization.id}/access`)
        .set('Authorization', `Bearer ${residentToken}`);
      expect(asResident.status).toBe(403);

      const asGuard = await request(app.getHttpServer())
        .get(`/api/v1/organizations/${organization.id}/access`)
        .set('Authorization', `Bearer ${guardToken}`);
      expect(asGuard.status).toBe(403);
    });
  });

  describe('current visitors', () => {
    it('lists a visitor who entered but has not exited', async () => {
      const { organization, rawToken, gate, guardUser, visitor } = await setupGateAndPass(prisma, {
        maxUses: null,
      });
      const guardToken = await accessTokenFor(app, guardUser.email);
      await confirmEntry(guardToken, gate.id, rawToken);

      const { user: admin } = await createUserWithMembership(
        prisma,
        'ORGANIZATION_ADMIN',
        organization.id,
      );
      const adminToken = await accessTokenFor(app, admin.email);

      const response = await request(app.getHttpServer())
        .get(`/api/v1/organizations/${organization.id}/access/current`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(response.status).toBe(200);
      expect(response.body).toHaveLength(1);
      expect(response.body[0].visitorName).toBe(visitor.fullName);
    });

    it('excludes a visitor who has already exited', async () => {
      const { organization, rawToken, gate, guardUser } = await setupGateAndPass(prisma, {
        maxUses: null,
      });
      const guardToken = await accessTokenFor(app, guardUser.email);
      await confirmEntry(guardToken, gate.id, rawToken);
      await request(app.getHttpServer())
        .post(`/api/v1/security/gates/${gate.id}/exits`)
        .set('Authorization', `Bearer ${guardToken}`)
        .send({ token: rawToken, idempotencyKey: randomUUID() });

      const { user: admin } = await createUserWithMembership(
        prisma,
        'ORGANIZATION_ADMIN',
        organization.id,
      );
      const adminToken = await accessTokenFor(app, admin.email);

      const response = await request(app.getHttpServer())
        .get(`/api/v1/organizations/${organization.id}/access/current`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(response.body).toHaveLength(0);
    });

    it('never returns a visitor from another organization', async () => {
      const { rawToken, gate, guardUser } = await setupGateAndPass(prisma, { maxUses: null });
      const guardToken = await accessTokenFor(app, guardUser.email);
      await confirmEntry(guardToken, gate.id, rawToken);

      const { organization: otherOrg } = await createResidentWithUnit(prisma);
      const { user: otherAdmin } = await createUserWithMembership(
        prisma,
        'ORGANIZATION_ADMIN',
        otherOrg.id,
      );
      const otherAdminToken = await accessTokenFor(app, otherAdmin.email);

      const response = await request(app.getHttpServer())
        .get(`/api/v1/organizations/${otherOrg.id}/access/current`)
        .set('Authorization', `Bearer ${otherAdminToken}`);

      expect(response.body).toHaveLength(0);
    });
  });
});
