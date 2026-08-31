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
  createUnit,
  createUser,
  createUserWithMembership,
} from './utils/fixtures.js';
import { accessTokenFor } from './utils/auth.js';

describe('Platform super admin (e2e)', () => {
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

  /**
   * Confirms this new route family coexists with, and does not weaken,
   * the Phase 3 guarantee (phase3-authorization.e2e-spec.ts) that a
   * platform super admin never implicitly bypasses tenant-scoped routes
   * — and separately, that an ordinary org admin (no platformRole) is
   * just as firmly denied the platform routes.
   */
  it('rejects an organization admin with no platformRole', async () => {
    const { user } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
    const token = await accessTokenFor(app, user.email);

    const response = await request(app.getHttpServer())
      .get('/api/v1/platform/organizations')
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(403);
  });

  it('lists every organization with correct counts, for a platform super admin', async () => {
    const orgA = await createOrganization(prisma, 'Condominio A');
    await createUnit(prisma, orgA.id);
    await createUnit(prisma, orgA.id);
    await createUserWithMembership(prisma, 'RESIDENT', orgA.id);
    await createUserWithMembership(prisma, 'SECURITY_GUARD', orgA.id);

    const orgB = await createOrganization(prisma, 'Condominio B');
    await createUnit(prisma, orgB.id);

    const superAdmin = await createUser(prisma, { platformRole: 'PLATFORM_SUPER_ADMIN' });
    const token = await accessTokenFor(app, superAdmin.email);

    const response = await request(app.getHttpServer())
      .get('/api/v1/platform/organizations')
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    const rowA = response.body.find((row: { id: string }) => row.id === orgA.id);
    const rowB = response.body.find((row: { id: string }) => row.id === orgB.id);
    expect(rowA).toMatchObject({ unitsCount: 2, residentsCount: 1, guardsCount: 1 });
    expect(rowB).toMatchObject({ unitsCount: 1, residentsCount: 0, guardsCount: 0 });
  });

  it("lets a platform super admin drill into an org's dashboard without being a member of it", async () => {
    const organization = await createOrganization(prisma);
    await createUnit(prisma, organization.id);
    const superAdmin = await createUser(prisma, { platformRole: 'PLATFORM_SUPER_ADMIN' });
    const token = await accessTokenFor(app, superAdmin.email);

    const response = await request(app.getHttpServer())
      .get(`/api/v1/platform/organizations/${organization.id}/dashboard`)
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body.units).toBe(1);
  });

  it('audits every successful platform-board access', async () => {
    const superAdmin = await createUser(prisma, { platformRole: 'PLATFORM_SUPER_ADMIN' });
    const token = await accessTokenFor(app, superAdmin.email);

    await request(app.getHttpServer())
      .get('/api/v1/platform/organizations')
      .set('Authorization', `Bearer ${token}`);

    const auditEvent = await prisma.auditEvent.findFirst({
      where: { actorId: superAdmin.id, action: 'PLATFORM_ADMIN_SENSITIVE_ACCESS' },
    });
    expect(auditEvent).toBeTruthy();
  });

  it('never leaks a platform-scoped token to unauthenticated requests', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/platform/organizations');
    expect(response.status).toBe(401);
  });

  describe('creating an organization', () => {
    it('creates the org, provisions its first admin, and returns an activation URL', async () => {
      const superAdmin = await createUser(prisma, { platformRole: 'PLATFORM_SUPER_ADMIN' });
      const token = await accessTokenFor(app, superAdmin.email);

      const response = await request(app.getHttpServer())
        .post('/api/v1/platform/organizations')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'Residencial Nuevo',
          adminFullName: 'Nueva Admin',
          adminEmail: 'nueva.admin@test.acceso.local',
        });

      expect(response.status).toBe(201);
      expect(response.body.organization).toMatchObject({
        name: 'Residencial Nuevo',
        unitsCount: 0,
        residentsCount: 0,
        guardsCount: 0,
      });
      expect(response.body.admin).toMatchObject({
        fullName: 'Nueva Admin',
        email: 'nueva.admin@test.acceso.local',
      });
      expect(response.body.activation.required).toBe(true);
      expect(response.body.activation.activationUrl).toMatch(/\/activate\?token=/);

      const membership = await prisma.organizationMembership.findFirst({
        where: { organizationId: response.body.organization.id },
        include: { user: true },
      });
      expect(membership).toMatchObject({ role: 'ORGANIZATION_ADMIN' });
      expect(membership?.user.email).toBe('nueva.admin@test.acceso.local');
    });

    it('audits ORGANIZATION_CREATED against the new organization', async () => {
      const superAdmin = await createUser(prisma, { platformRole: 'PLATFORM_SUPER_ADMIN' });
      const token = await accessTokenFor(app, superAdmin.email);

      const response = await request(app.getHttpServer())
        .post('/api/v1/platform/organizations')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'Residencial Auditado',
          adminFullName: 'Admin Auditado',
          adminEmail: 'admin.auditado@test.acceso.local',
        });

      const auditEvent = await prisma.auditEvent.findFirst({
        where: {
          organizationId: response.body.organization.id,
          actorId: superAdmin.id,
          action: 'ORGANIZATION_CREATED',
        },
      });
      expect(auditEvent).toBeTruthy();
    });

    it('a newly created org is immediately visible on the cross-organization board', async () => {
      const superAdmin = await createUser(prisma, { platformRole: 'PLATFORM_SUPER_ADMIN' });
      const token = await accessTokenFor(app, superAdmin.email);

      const created = await request(app.getHttpServer())
        .post('/api/v1/platform/organizations')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'Residencial Visible',
          adminFullName: 'Admin Visible',
          adminEmail: 'admin.visible@test.acceso.local',
        });

      const list = await request(app.getHttpServer())
        .get('/api/v1/platform/organizations')
        .set('Authorization', `Bearer ${token}`);

      expect(list.body.map((row: { id: string }) => row.id)).toContain(
        created.body.organization.id,
      );
    });

    it('rejects an organization admin with no platformRole from creating an organization', async () => {
      const { user } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .post('/api/v1/platform/organizations')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'Should Not Exist',
          adminFullName: 'Nobody',
          adminEmail: 'nobody@test.acceso.local',
        });

      expect(response.status).toBe(403);
    });

    it('rejects a missing admin email with a validation error', async () => {
      const superAdmin = await createUser(prisma, { platformRole: 'PLATFORM_SUPER_ADMIN' });
      const token = await accessTokenFor(app, superAdmin.email);

      const response = await request(app.getHttpServer())
        .post('/api/v1/platform/organizations')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Residencial Incompleto', adminFullName: 'Admin Incompleto' });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });

    /**
     * Unlike resident/guard provisioning, an org-admin email that already
     * belongs to an existing User is a hard stop, not a silent
     * attach-a-membership-to-the-existing-identity — see
     * OrganizationAdminEmailExistsException's doc comment. Also confirms
     * no orphaned empty organization is left behind when this happens.
     */
    it('rejects an admin email that already belongs to an existing user, without creating the organization', async () => {
      const { user: existingUser } = await createUserWithMembership(prisma, 'RESIDENT');
      const superAdmin = await createUser(prisma, { platformRole: 'PLATFORM_SUPER_ADMIN' });
      const token = await accessTokenFor(app, superAdmin.email);

      const beforeCount = await prisma.organization.count();

      const response = await request(app.getHttpServer())
        .post('/api/v1/platform/organizations')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'Residencial Colision',
          adminFullName: 'Nombre Distinto',
          adminEmail: existingUser.email,
        });

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe('ORGANIZATION_ADMIN_EMAIL_EXISTS');

      const afterCount = await prisma.organization.count();
      expect(afterCount).toBe(beforeCount);

      const membershipCount = await prisma.organizationMembership.count({
        where: { userId: existingUser.id },
      });
      expect(membershipCount).toBe(1);
    });
  });
});
