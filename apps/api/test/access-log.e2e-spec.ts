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

  /**
   * Guard-facing EXIT scanning was removed from the product entirely
   * (guards never check visitors on the way out) — see
   * apps/api/src/access/access.service.ts::currentVisitors's doc
   * comment. With no code path left that ever creates an EXIT
   * AccessEvent, "currently inside" (latest movement per pass is ENTRY)
   * stopped being meaningful: it would keep growing forever. This
   * endpoint now means "entered today" (the organization's own calendar
   * day) instead — same route/DTO shape, corrected logic.
   */
  describe("today's entries", () => {
    it('lists a visitor who entered today', async () => {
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

    it('excludes a visitor who entered on a previous day', async () => {
      const { organization, rawToken, gate, guardUser, accessPass, visitor, unit } =
        await setupGateAndPass(prisma, { maxUses: null });
      const guardToken = await accessTokenFor(app, guardUser.email);
      await confirmEntry(guardToken, gate.id, rawToken);

      // Backdate the just-created ENTRY event to yesterday — simulating a
      // visitor who entered on a prior calendar day, which "today's
      // entries" must not surface.
      await prisma.accessEvent.updateMany({
        where: { accessPassId: accessPass.id, eventType: 'ENTRY' },
        data: { occurredAt: new Date(Date.now() - 25 * 60 * 60 * 1000) },
      });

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

      // Sanity check: the backdated event is still real, tenant-scoped
      // history — just not part of "today."
      const historical = await prisma.accessEvent.findFirst({
        where: { accessPassId: accessPass.id, eventType: 'ENTRY' },
      });
      expect(historical?.visitorId).toBe(visitor.id);
      expect(historical?.unitId).toBe(unit.id);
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
