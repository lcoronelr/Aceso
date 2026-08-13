import 'reflect-metadata';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { hashPassword } from '@acceso/security';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { createTestApp } from './utils/test-app.js';
import { resetDatabase } from './utils/reset-database.js';
import {
  createGate,
  createOrganization,
  createUnit,
  createUserWithMembership,
  TEST_PASSWORD,
} from './utils/fixtures.js';
import { accessTokenFor } from './utils/auth.js';

describe('Phase 3 authorization edge cases (e2e)', () => {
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
  });

  it("residents cannot access another resident's detail via /residents/:membershipId", async () => {
    const organization = await createOrganization(prisma);
    const { membership: residentA } = await createUserWithMembership(
      prisma,
      'RESIDENT',
      organization.id,
    );
    const { user: residentB } = await createUserWithMembership(prisma, 'RESIDENT', organization.id);
    const tokenB = await accessTokenFor(app, residentB.email);

    const response = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${organization.id}/residents/${residentA.id}`)
      .set('Authorization', `Bearer ${tokenB}`);

    // Residents have no role permitting the /residents collection at all.
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN_ROLE');
  });

  it('a guard cannot reach any organization-admin resource (units, residents, guards, gates)', async () => {
    const { user, organization } = await createUserWithMembership(prisma, 'SECURITY_GUARD');
    const token = await accessTokenFor(app, user.email);

    const paths = [
      `/api/v1/organizations/${organization.id}/units`,
      `/api/v1/organizations/${organization.id}/residents`,
      `/api/v1/organizations/${organization.id}/guards`,
      `/api/v1/organizations/${organization.id}/gates`,
    ];

    for (const path of paths) {
      const response = await request(app.getHttpServer())
        .get(path)
        .set('Authorization', `Bearer ${token}`);
      expect(response.status).toBe(403);
    }
  });

  it('a platform super admin does not silently bypass tenant/role checks on the new Phase 3 resources', async () => {
    const organization = await createOrganization(prisma);
    await createUnit(prisma, organization.id);
    const superAdmin = await prisma.user.create({
      data: {
        email: `superadmin-${Date.now()}@test.acceso.local`,
        fullName: 'Super Admin',
        passwordHash: await hashPassword(TEST_PASSWORD),
        platformRole: 'PLATFORM_SUPER_ADMIN',
      },
    });
    const token = await accessTokenFor(app, superAdmin.email);

    const response = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${organization.id}/units`)
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN_TENANT');
  });

  it("a manipulated organizationId in the URL cannot be used to read another tenant's gate", async () => {
    const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
    const token = await accessTokenFor(app, user.email);
    const otherOrg = await createOrganization(prisma);
    const otherGate = await createGate(prisma, otherOrg.id);

    // Caller's own org in the URL, but requesting a gate id that actually
    // belongs to a different org — must 404, not silently succeed.
    const response = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${organization.id}/gates/${otherGate.id}`)
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(404);
  });

  describe('audit coverage', () => {
    it('creating a unit, gate, and provisioning a resident/guard each produce an audit event', async () => {
      const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
      const token = await accessTokenFor(app, user.email);

      await request(app.getHttpServer())
        .post(`/api/v1/organizations/${organization.id}/units`)
        .set('Authorization', `Bearer ${token}`)
        .send({ code: 'audit-unit', displayName: 'Audit Unit' });

      await request(app.getHttpServer())
        .post(`/api/v1/organizations/${organization.id}/gates`)
        .set('Authorization', `Bearer ${token}`)
        .send({ code: 'audit-gate', name: 'Audit Gate' });

      await request(app.getHttpServer())
        .post(`/api/v1/organizations/${organization.id}/residents`)
        .set('Authorization', `Bearer ${token}`)
        .send({ email: 'audit-resident@test.acceso.local', fullName: 'Audit Resident' });

      await request(app.getHttpServer())
        .post(`/api/v1/organizations/${organization.id}/guards`)
        .set('Authorization', `Bearer ${token}`)
        .send({ email: 'audit-guard@test.acceso.local', fullName: 'Audit Guard' });

      const actions = await prisma.auditEvent.findMany({
        where: { organizationId: organization.id },
        select: { action: true },
      });
      const actionSet = new Set(actions.map((a) => a.action));

      expect(actionSet.has('UNIT_CREATED')).toBe(true);
      expect(actionSet.has('GATE_CREATED')).toBe(true);
      expect(actionSet.has('RESIDENT_MEMBERSHIP_CREATED')).toBe(true);
      expect(actionSet.has('GUARD_MEMBERSHIP_CREATED')).toBe(true);
      expect(actionSet.has('USER_ACTIVATION_CREATED')).toBe(true);
    });

    it('assigning and removing a resident from a unit produces matching audit events', async () => {
      const { organization, membership } = await createUserWithMembership(prisma, 'RESIDENT');
      const { user: admin } = await createUserWithMembership(
        prisma,
        'ORGANIZATION_ADMIN',
        organization.id,
      );
      const unit = await createUnit(prisma, organization.id);
      const token = await accessTokenFor(app, admin.email);

      await request(app.getHttpServer())
        .post(`/api/v1/organizations/${organization.id}/units/${unit.id}/residents`)
        .set('Authorization', `Bearer ${token}`)
        .send({ membershipId: membership.id, relationshipType: 'OWNER' });

      await request(app.getHttpServer())
        .delete(
          `/api/v1/organizations/${organization.id}/units/${unit.id}/residents/${membership.id}`,
        )
        .set('Authorization', `Bearer ${token}`);

      const actions = await prisma.auditEvent.findMany({
        where: { organizationId: organization.id },
        select: { action: true },
      });
      const actionSet = new Set(actions.map((a) => a.action));

      expect(actionSet.has('RESIDENT_ASSIGNED_TO_UNIT')).toBe(true);
      expect(actionSet.has('RESIDENT_REMOVED_FROM_UNIT')).toBe(true);
    });

    it('activation audit metadata never contains the raw token or password', async () => {
      const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
      const token = await accessTokenFor(app, user.email);

      const provisionResponse = await request(app.getHttpServer())
        .post(`/api/v1/organizations/${organization.id}/residents`)
        .set('Authorization', `Bearer ${token}`)
        .send({ email: 'secretcheck@test.acceso.local', fullName: 'Secret Check' });

      const rawToken = new URL(provisionResponse.body.activation.activationUrl).searchParams.get(
        'token',
      );
      expect(rawToken).toBeTruthy();

      const events = await prisma.auditEvent.findMany({
        where: { organizationId: organization.id, action: 'USER_ACTIVATION_CREATED' },
      });
      const serialized = JSON.stringify(events);
      expect(serialized).not.toContain(rawToken);
      expect(serialized).not.toContain('password');
    });
  });
});
