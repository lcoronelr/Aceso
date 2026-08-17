import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { hashToken } from '@acceso/security';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { createTestApp } from './utils/test-app.js';
import { resetDatabase } from './utils/reset-database.js';
import { resetRateLimits } from './utils/reset-rate-limits.js';
import {
  createResidentWithUnit,
  createUserWithMembership,
  createVisitor,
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

    /**
     * Phase 7: the old implementation derived "currently inside" from
     * only the most recent 500 ENTRY/EXIT events org-wide (application-
     * code grouping over a bounded window). That silently lost track of
     * any visitor whose last movement predated the window. This test
     * manufactures 520+ more-recent "noise" events (all of which
     * exited) after the real visitor's ENTRY, so the real ENTRY would
     * fall outside any 500-row window — proving the new `DISTINCT ON`
     * query is correct regardless of how much history exists, not just
     * within a recent slice of it.
     */
    it('remains correct with more than 500 historical access events (not a bounded window)', async () => {
      const { organization, unit, rawToken, gate, guardUser, visitor } = await setupGateAndPass(
        prisma,
        { maxUses: null },
      );
      const guardToken = await accessTokenFor(app, guardUser.email);
      await confirmEntry(guardToken, gate.id, rawToken);

      const NOISE_PASS_COUNT = 260;
      const now = new Date();
      const noiseVisitor = await createVisitor(prisma, organization.id, {
        fullName: 'Noise Visitor',
      });

      const invitationsData = Array.from({ length: NOISE_PASS_COUNT }, (_, i) => ({
        id: `noise-inv-${i}-${randomUUID()}`,
        organizationId: organization.id,
        unitId: unit.id,
        createdByUserId: guardUser.id,
        visitorName: 'Noise Visitor',
        type: 'SINGLE_USE' as const,
        status: 'REGISTERED' as const,
        validFrom: now,
        validUntil: new Date(now.getTime() + 3_600_000),
        maxUses: 1,
        registrationTokenHash: hashToken(`noise-reg-${i}-${randomUUID()}`),
        registrationTokenExpiresAt: new Date(now.getTime() + 3_600_000),
      }));
      await prisma.invitation.createMany({ data: invitationsData });

      const passesData = invitationsData.map((inv, i) => ({
        id: `noise-pass-${i}-${randomUUID()}`,
        organizationId: organization.id,
        invitationId: inv.id,
        visitorId: noiseVisitor.id,
        unitId: unit.id,
        status: 'USED' as const,
        tokenHash: hashToken(`noise-pass-token-${i}-${randomUUID()}`),
        validFrom: now,
        validUntil: new Date(now.getTime() + 3_600_000),
        maxUses: 1,
        useCount: 1,
      }));
      await prisma.accessPass.createMany({ data: passesData });

      // Every noise pass gets an ENTRY immediately followed by an EXIT,
      // all timestamped AFTER the real visitor's entry above, and all
      // through the same gate/unit.
      const eventsData = passesData.flatMap((pass, i) => {
        const entryAt = new Date(now.getTime() + 1000 + i * 10);
        const exitAt = new Date(entryAt.getTime() + 5);
        return [
          {
            organizationId: organization.id,
            visitorId: noiseVisitor.id,
            accessPassId: pass.id,
            invitationId: pass.invitationId,
            unitId: unit.id,
            gateId: gate.id,
            eventType: 'ENTRY' as const,
            occurredAt: entryAt,
          },
          {
            organizationId: organization.id,
            visitorId: noiseVisitor.id,
            accessPassId: pass.id,
            invitationId: pass.invitationId,
            unitId: unit.id,
            gateId: gate.id,
            eventType: 'EXIT' as const,
            occurredAt: exitAt,
          },
        ];
      });
      await prisma.accessEvent.createMany({ data: eventsData });
      expect(eventsData.length).toBeGreaterThan(500);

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
      const names = response.body.map((row: { visitorName: string }) => row.visitorName);
      expect(names).toContain(visitor.fullName);
      // Every noise visitor already exited — none should appear.
      expect(names.filter((name: string) => name === 'Noise Visitor')).toHaveLength(0);
    });
  });
});
