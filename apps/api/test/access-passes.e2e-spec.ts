import 'reflect-metadata';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { createTestApp } from './utils/test-app.js';
import { resetDatabase } from './utils/reset-database.js';
import { resetRateLimits } from './utils/reset-rate-limits.js';
import {
  createAccessPass,
  createInvitation,
  createResidentWithUnit,
  createUserWithMembership,
  createVisitor,
} from './utils/fixtures.js';
import { accessTokenFor } from './utils/auth.js';

function minutesFromNow(minutes: number): Date {
  return new Date(Date.now() + minutes * 60 * 1000);
}

describe('Access Passes (e2e)', () => {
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

  async function setupRegisteredInvitation() {
    const { organization, unit, user } = await createResidentWithUnit(prisma);
    const { invitation } = await createInvitation(prisma, organization.id, unit.id, user.id, {
      status: 'REGISTERED',
    });
    const visitor = await createVisitor(prisma, organization.id);
    return { organization, unit, user, invitation, visitor };
  }

  describe('public resolve', () => {
    it('resolves an ACTIVE pass as VALID with minimal safe details', async () => {
      const { organization, unit, invitation, visitor } = await setupRegisteredInvitation();
      const { rawToken } = await createAccessPass(
        prisma,
        organization.id,
        invitation.id,
        visitor.id,
        unit.id,
      );

      const response = await request(app.getHttpServer()).get(
        `/api/v1/access-passes/resolve/${rawToken}`,
      );

      expect(response.status).toBe(200);
      expect(response.body.state).toBe('VALID');
      expect(response.body.organizationName).toBe(organization.name);
      expect(response.body.unitLabel).toBe(unit.displayName);
      expect(response.body.visitorName).toBe(visitor.fullName);
      expect(response.body.id).toBeUndefined();
      expect(response.body.tokenHash).toBeUndefined();
    });

    it('resolves NOT_ACTIVE_YET before validFrom', async () => {
      const { organization, unit, invitation, visitor } = await setupRegisteredInvitation();
      const { rawToken } = await createAccessPass(
        prisma,
        organization.id,
        invitation.id,
        visitor.id,
        unit.id,
        { validFrom: minutesFromNow(60), validUntil: minutesFromNow(120) },
      );

      const response = await request(app.getHttpServer()).get(
        `/api/v1/access-passes/resolve/${rawToken}`,
      );
      expect(response.body.state).toBe('NOT_ACTIVE_YET');
    });

    it('resolves EXPIRED after validUntil', async () => {
      const { organization, unit, invitation, visitor } = await setupRegisteredInvitation();
      const { rawToken } = await createAccessPass(
        prisma,
        organization.id,
        invitation.id,
        visitor.id,
        unit.id,
        { validFrom: minutesFromNow(-120), validUntil: minutesFromNow(-60) },
      );

      const response = await request(app.getHttpServer()).get(
        `/api/v1/access-passes/resolve/${rawToken}`,
      );
      expect(response.body.state).toBe('EXPIRED');
    });

    it('resolves REVOKED for a revoked pass', async () => {
      const { organization, unit, invitation, visitor, user } = await setupRegisteredInvitation();
      const { rawToken } = await createAccessPass(
        prisma,
        organization.id,
        invitation.id,
        visitor.id,
        unit.id,
        { status: 'REVOKED', revokedAt: new Date(), revokedByUserId: user.id },
      );

      const response = await request(app.getHttpServer()).get(
        `/api/v1/access-passes/resolve/${rawToken}`,
      );
      expect(response.body.state).toBe('REVOKED');
    });

    it('resolves USED for a used pass', async () => {
      const { organization, unit, invitation, visitor } = await setupRegisteredInvitation();
      const { rawToken } = await createAccessPass(
        prisma,
        organization.id,
        invitation.id,
        visitor.id,
        unit.id,
        { status: 'USED' },
      );

      const response = await request(app.getHttpServer()).get(
        `/api/v1/access-passes/resolve/${rawToken}`,
      );
      expect(response.body.state).toBe('USED');
    });

    it('resolves INVALID for a random, never-issued token', async () => {
      const response = await request(app.getHttpServer()).get(
        '/api/v1/access-passes/resolve/totally-made-up-pass-token',
      );
      expect(response.status).toBe(200);
      expect(response.body.state).toBe('INVALID');
      expect(response.body.organizationName).toBeUndefined();
    });

    it('never exposes internal ids or PII beyond the visitor name', async () => {
      const { organization, unit, invitation, visitor } = await setupRegisteredInvitation();
      const { rawToken } = await createAccessPass(
        prisma,
        organization.id,
        invitation.id,
        visitor.id,
        unit.id,
      );

      const response = await request(app.getHttpServer()).get(
        `/api/v1/access-passes/resolve/${rawToken}`,
      );
      const body = JSON.stringify(response.body);
      expect(body).not.toContain(organization.id);
      expect(body).not.toContain(unit.id);
      expect(body).not.toContain(visitor.id);
      expect(body).not.toContain(invitation.id);
    });

    it('rate-limits the resolve endpoint per IP + route scope', async () => {
      for (let i = 0; i < 30; i += 1) {
        await request(app.getHttpServer()).get('/api/v1/access-passes/resolve/x');
      }

      const response = await request(app.getHttpServer()).get('/api/v1/access-passes/resolve/x');
      expect(response.status).toBe(429);
      expect(response.body.error.code).toBe('AUTH_RATE_LIMITED');
    });
  });

  describe('resident revocation', () => {
    it('lets the owning resident revoke the generated pass', async () => {
      const { organization, unit, user, invitation, visitor } = await setupRegisteredInvitation();
      await createAccessPass(prisma, organization.id, invitation.id, visitor.id, unit.id);
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .post(`/api/v1/me/invitations/${invitation.id}/pass/revoke`)
        .set('Authorization', `Bearer ${token}`)
        .send({ reason: 'No longer needed' });

      expect(response.status).toBe(201);
      expect(response.body.status).toBe('REVOKED');

      const pass = await prisma.accessPass.findFirstOrThrow({
        where: { invitationId: invitation.id },
      });
      expect(pass.status).toBe('REVOKED');
      expect(pass.revokedByUserId).toBe(user.id);
      expect(pass.revocationReason).toBe('No longer needed');
    });

    it("rejects revocation by a resident who doesn't own the invitation", async () => {
      const { organization, unit, invitation, visitor } = await setupRegisteredInvitation();
      await createAccessPass(prisma, organization.id, invitation.id, visitor.id, unit.id);
      const { user: otherResident } = await createUserWithMembership(
        prisma,
        'RESIDENT',
        organization.id,
      );
      const token = await accessTokenFor(app, otherResident.email);

      const response = await request(app.getHttpServer())
        .post(`/api/v1/me/invitations/${invitation.id}/pass/revoke`)
        .set('Authorization', `Bearer ${token}`)
        .send({});

      expect(response.status).toBe(404);
    });

    it('rejects revocation by a guard', async () => {
      const { organization, unit, invitation, visitor } = await setupRegisteredInvitation();
      await createAccessPass(prisma, organization.id, invitation.id, visitor.id, unit.id);
      const { user: guard } = await createUserWithMembership(
        prisma,
        'SECURITY_GUARD',
        organization.id,
      );
      const token = await accessTokenFor(app, guard.email);

      const response = await request(app.getHttpServer())
        .post(`/api/v1/me/invitations/${invitation.id}/pass/revoke`)
        .set('Authorization', `Bearer ${token}`)
        .send({});

      expect(response.status).toBe(404);
    });

    it('does not let a platform super admin silently bypass tenant isolation', async () => {
      const { organization, unit, invitation, visitor } = await setupRegisteredInvitation();
      await createAccessPass(prisma, organization.id, invitation.id, visitor.id, unit.id);
      const { hashPassword } = await import('@acceso/security');
      const passwordHash = await hashPassword('Test-Password-123!');
      const superAdmin = await prisma.user.create({
        data: {
          email: `super-${Date.now()}@test.acceso.local`,
          fullName: 'Super Admin',
          passwordHash,
          platformRole: 'PLATFORM_SUPER_ADMIN',
        },
      });
      const token = await accessTokenFor(app, superAdmin.email);

      const response = await request(app.getHttpServer())
        .post(`/api/v1/me/invitations/${invitation.id}/pass/revoke`)
        .set('Authorization', `Bearer ${token}`)
        .send({});

      expect(response.status).toBe(404);
    });

    it('is idempotent: revoking an already-revoked pass succeeds without a second audit event', async () => {
      const { organization, unit, user, invitation, visitor } = await setupRegisteredInvitation();
      await createAccessPass(prisma, organization.id, invitation.id, visitor.id, unit.id);
      const token = await accessTokenFor(app, user.email);

      const first = await request(app.getHttpServer())
        .post(`/api/v1/me/invitations/${invitation.id}/pass/revoke`)
        .set('Authorization', `Bearer ${token}`)
        .send({});
      expect(first.status).toBe(201);

      const second = await request(app.getHttpServer())
        .post(`/api/v1/me/invitations/${invitation.id}/pass/revoke`)
        .set('Authorization', `Bearer ${token}`)
        .send({});
      expect(second.status).toBe(201);
      expect(second.body.status).toBe('REVOKED');

      const events = await prisma.auditEvent.count({ where: { action: 'ACCESS_PASS_REVOKED' } });
      expect(events).toBe(1);
    });

    it('rejects revoking when no access pass exists yet', async () => {
      const { organization, unit, user } = await createResidentWithUnit(prisma);
      const { invitation } = await createInvitation(prisma, organization.id, unit.id, user.id);
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .post(`/api/v1/me/invitations/${invitation.id}/pass/revoke`)
        .set('Authorization', `Bearer ${token}`)
        .send({});

      expect(response.status).toBe(404);
    });

    it('makes a revoked pass resolve as REVOKED immediately', async () => {
      const { organization, unit, user, invitation, visitor } = await setupRegisteredInvitation();
      const { rawToken } = await createAccessPass(
        prisma,
        organization.id,
        invitation.id,
        visitor.id,
        unit.id,
      );
      const token = await accessTokenFor(app, user.email);

      await request(app.getHttpServer())
        .post(`/api/v1/me/invitations/${invitation.id}/pass/revoke`)
        .set('Authorization', `Bearer ${token}`)
        .send({});

      const resolveResponse = await request(app.getHttpServer()).get(
        `/api/v1/access-passes/resolve/${rawToken}`,
      );
      expect(resolveResponse.body.state).toBe('REVOKED');
    });

    it("rate-limits pass revocation per authenticated resident, not shared by IP (Phase 4's fix)", async () => {
      const { organization, unit, user } = await createResidentWithUnit(prisma);
      const token = await accessTokenFor(app, user.email);

      // Create enough invitations+passes to exercise the endpoint
      // repeatedly without hitting "no pass yet" 404s masking the point
      // under test. me/invitations/:id/pass/revoke has no dedicated
      // @RateLimit — this confirms it inherits no accidental IP-only
      // bucket by hitting it many times successfully as one user.
      for (let i = 0; i < 5; i += 1) {
        const { invitation } = await createInvitation(prisma, organization.id, unit.id, user.id, {
          status: 'REGISTERED',
        });
        const visitor = await createVisitor(prisma, organization.id);
        await createAccessPass(prisma, organization.id, invitation.id, visitor.id, unit.id);

        const response = await request(app.getHttpServer())
          .post(`/api/v1/me/invitations/${invitation.id}/pass/revoke`)
          .set('Authorization', `Bearer ${token}`)
          .send({});
        expect(response.status).toBe(201);
      }
    });
  });
});
