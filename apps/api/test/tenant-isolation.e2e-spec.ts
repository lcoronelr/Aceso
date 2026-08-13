import 'reflect-metadata';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { hashPassword } from '@acceso/security';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { createTestApp } from './utils/test-app.js';
import { resetDatabase } from './utils/reset-database.js';
import {
  createMembership,
  createOrganization,
  createUserWithMembership,
  TEST_PASSWORD,
} from './utils/fixtures.js';

describe('Tenant isolation and RBAC (e2e)', () => {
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

  async function accessTokenFor(email: string) {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: TEST_PASSWORD });
    return response.body.accessToken as string;
  }

  it('rejects an unauthenticated request to a protected tenant resource', async () => {
    const { organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');

    const response = await request(app.getHttpServer()).get(
      `/api/v1/organizations/${organization.id}/members`,
    );

    expect(response.status).toBe(401);
  });

  it('rejects a resident (insufficient role) from the admin-only member list', async () => {
    const { user, organization } = await createUserWithMembership(prisma, 'RESIDENT');
    const token = await accessTokenFor(user.email);

    const response = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${organization.id}/members`)
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN_ROLE');
  });

  it('allows an organization admin to list members of their own tenant', async () => {
    const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
    const token = await accessTokenFor(user.email);

    const response = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${organization.id}/members`)
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body).toHaveLength(1);
    expect(response.body[0].userId).toBe(user.id);
  });

  it('denies an organization admin access to a different tenant', async () => {
    const { user } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
    const otherOrg = await createOrganization(prisma, 'Other Org');
    const token = await accessTokenFor(user.email);

    const response = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${otherOrg.id}/members`)
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN_TENANT');
  });

  it("does not let a client-supplied organizationId that exists (but isn't theirs) override membership", async () => {
    // Resident B is a REAL member of orgB. Resident A has no membership
    // there at all. A malicious/mistaken organizationId in the URL must
    // not grant A access just because orgB and the membership are real.
    const {
      user: residentB,
      organization: orgB,
      membership: membershipB,
    } = await createUserWithMembership(prisma, 'RESIDENT');
    const { user: residentA } = await createUserWithMembership(prisma, 'RESIDENT');
    const tokenA = await accessTokenFor(residentA.email);

    const response = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${orgB.id}/members/${membershipB.id}`)
      .set('Authorization', `Bearer ${tokenA}`);

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN_TENANT');
    expect(residentB.id).not.toBe(residentA.id);
  });

  it("a resident cannot view another resident's membership within the SAME organization", async () => {
    const organization = await createOrganization(prisma);
    const { user: residentA, membership: membershipA } = await createUserWithMembership(
      prisma,
      'RESIDENT',
      organization.id,
    );
    const { user: residentB } = await createUserWithMembership(prisma, 'RESIDENT', organization.id);
    const tokenB = await accessTokenFor(residentB.email);

    const response = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${organization.id}/members/${membershipA.id}`)
      .set('Authorization', `Bearer ${tokenB}`);

    expect(response.status).toBe(403);
    expect(residentA.id).not.toBe(residentB.id);
  });

  it('a resident CAN view their own membership record', async () => {
    const { user, organization, membership } = await createUserWithMembership(prisma, 'RESIDENT');
    const token = await accessTokenFor(user.email);

    const response = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${organization.id}/members/${membership.id}`)
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body.userId).toBe(user.id);
  });

  it('an organization admin CAN view any member record within their own tenant', async () => {
    const organization = await createOrganization(prisma);
    const { user: admin } = await createUserWithMembership(
      prisma,
      'ORGANIZATION_ADMIN',
      organization.id,
    );
    const { user: resident, membership: residentMembership } = await createUserWithMembership(
      prisma,
      'RESIDENT',
      organization.id,
    );
    const adminToken = await accessTokenFor(admin.email);

    const response = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${organization.id}/members/${residentMembership.id}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(response.status).toBe(200);
    expect(response.body.userId).toBe(resident.id);
  });

  it('handles a user with memberships in multiple organizations without conflating roles', async () => {
    const orgA = await createOrganization(prisma, 'Org A');
    const orgB = await createOrganization(prisma, 'Org B');
    const { user } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN', orgA.id);
    await createMembership(prisma, user.id, orgB.id, 'RESIDENT');
    const token = await accessTokenFor(user.email);

    const listOrgA = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${orgA.id}/members`)
      .set('Authorization', `Bearer ${token}`);
    const listOrgB = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${orgB.id}/members`)
      .set('Authorization', `Bearer ${token}`);

    // Admin in A: allowed to list.
    expect(listOrgA.status).toBe(200);
    // Only a resident in B: role check must deny the admin-only list,
    // proving org-scoped role resolution isn't globally conflated.
    expect(listOrgB.status).toBe(403);
    expect(listOrgB.body.error.code).toBe('FORBIDDEN_ROLE');
  });

  it('a platform super admin does not automatically bypass tenant authorization', async () => {
    const { organization } = await createUserWithMembership(prisma, 'RESIDENT');
    const superAdmin = await prisma.user.create({
      data: {
        email: `superadmin-${Date.now()}@test.acceso.local`,
        fullName: 'Super Admin',
        passwordHash: await hashPassword(TEST_PASSWORD),
        platformRole: 'PLATFORM_SUPER_ADMIN',
      },
    });
    const token = await accessTokenFor(superAdmin.email);

    // No OrganizationMembership row exists for this super admin in this
    // org — OrganizationRolesGuard must deny by default, since there is
    // no explicit @RequirePlatformSuperAdmin() pathway on this route.
    const response = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${organization.id}/members`)
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN_TENANT');
  });

  describe('tenant isolation at the service/query level', () => {
    it('findFirst scoped by (userId, organizationId) returns null for a non-member pair', async () => {
      const { user } = await createUserWithMembership(prisma, 'RESIDENT');
      const otherOrg = await createOrganization(prisma);

      const membership = await prisma.organizationMembership.findFirst({
        where: { userId: user.id, organizationId: otherOrg.id, status: 'ACTIVE' },
      });

      expect(membership).toBeNull();
    });

    it('findFirst scoped by (userId, organizationId) returns the row for a real member', async () => {
      const { user, organization, membership } = await createUserWithMembership(prisma, 'RESIDENT');

      const found = await prisma.organizationMembership.findFirst({
        where: { userId: user.id, organizationId: organization.id, status: 'ACTIVE' },
      });

      expect(found?.id).toBe(membership.id);
    });
  });
});
