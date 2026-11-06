import 'reflect-metadata';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DevEmailNotificationProvider } from '../src/notifications/providers/dev-email-notification.provider.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { createTestApp } from './utils/test-app.js';
import { resetDatabase } from './utils/reset-database.js';
import {
  createMembership,
  createOrganization,
  createUnit,
  createUser,
  createUserWithMembership,
  TEST_PASSWORD,
} from './utils/fixtures.js';
import { accessTokenFor } from './utils/auth.js';

describe('Residents (e2e)', () => {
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

  it('lets an admin provision a brand-new resident, returning an activation URL', async () => {
    const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
    const token = await accessTokenFor(app, user.email);

    const response = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${organization.id}/residents`)
      .set('Authorization', `Bearer ${token}`)
      .send({ email: 'newresident@test.acceso.local', fullName: 'New Resident' });

    expect(response.status).toBe(201);
    expect(response.body.membership.email).toBe('newresident@test.acceso.local');
    expect(response.body.activation.required).toBe(true);
    expect(response.body.activation.activationUrl).toMatch(/\/activate\?token=/);

    const dbUser = await prisma.user.findUniqueOrThrow({
      where: { email: 'newresident@test.acceso.local' },
    });
    expect(dbUser.passwordHash).toBeNull();
  });

  it('rejects provisioning the same email twice into the same organization', async () => {
    const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
    const token = await accessTokenFor(app, user.email);
    const body = { email: 'dup@test.acceso.local', fullName: 'Dup' };

    const first = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${organization.id}/residents`)
      .set('Authorization', `Bearer ${token}`)
      .send(body);
    expect(first.status).toBe(201);

    const second = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${organization.id}/residents`)
      .set('Authorization', `Bearer ${token}`)
      .send(body);
    expect(second.status).toBe(409);
  });

  it('lets an existing, already-activated user safely receive a membership in a second organization', async () => {
    const orgA = await createOrganization(prisma);
    const orgB = await createOrganization(prisma);
    await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN', orgA.id);
    const { user: adminB } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN', orgB.id);
    const existingUser = await createUser(prisma);
    await prisma.organizationMembership.create({
      data: { userId: existingUser.id, organizationId: orgA.id, role: 'RESIDENT' },
    });

    const tokenB = await accessTokenFor(app, adminB.email);
    const response = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${orgB.id}/residents`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ email: existingUser.email, fullName: existingUser.fullName });

    expect(response.status).toBe(201);
    // No activation needed — this identity is already activated.
    expect(response.body.activation.required).toBe(false);

    const memberships = await prisma.organizationMembership.findMany({
      where: { userId: existingUser.id },
    });
    expect(memberships).toHaveLength(2);
    expect(memberships.map((m) => m.organizationId).sort()).toEqual([orgA.id, orgB.id].sort());
  });

  it('assigns a resident to a unit in their own organization', async () => {
    const { organization, membership } = await createUserWithMembership(prisma, 'RESIDENT');
    const { user: admin } = await createUserWithMembership(
      prisma,
      'ORGANIZATION_ADMIN',
      organization.id,
    );
    const unit = await createUnit(prisma, organization.id);
    const adminToken = await accessTokenFor(app, admin.email);

    const response = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${organization.id}/units/${unit.id}/residents`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ membershipId: membership.id, relationshipType: 'OWNER', isPrimary: true });

    expect(response.status).toBe(201);
    expect(response.body.units).toHaveLength(1);
    expect(response.body.units[0].unitId).toBe(unit.id);
  });

  it('rejects assigning a resident to a unit in a different organization', async () => {
    const { organization, membership } = await createUserWithMembership(prisma, 'RESIDENT');
    const { user: admin } = await createUserWithMembership(
      prisma,
      'ORGANIZATION_ADMIN',
      organization.id,
    );
    const otherOrg = await createOrganization(prisma);
    const otherUnit = await createUnit(prisma, otherOrg.id);
    const adminToken = await accessTokenFor(app, admin.email);

    // Admin only administers `organization`, so this request is denied by
    // the tenant guard before the cross-org unit id is even considered.
    const response = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${otherOrg.id}/units/${otherUnit.id}/residents`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ membershipId: membership.id, relationshipType: 'OWNER' });

    expect(response.status).toBe(403);
  });

  it("rejects assigning a resident to another organization's unit even through the resident's own org path", async () => {
    const { organization, membership } = await createUserWithMembership(prisma, 'RESIDENT');
    const { user: admin } = await createUserWithMembership(
      prisma,
      'ORGANIZATION_ADMIN',
      organization.id,
    );
    const otherOrg = await createOrganization(prisma);
    const otherUnit = await createUnit(prisma, otherOrg.id);
    const adminToken = await accessTokenFor(app, admin.email);

    const response = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${organization.id}/units/${otherUnit.id}/residents`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ membershipId: membership.id, relationshipType: 'OWNER' });

    expect(response.status).toBe(404);
  });

  it('lets a resident belong to multiple units', async () => {
    const { organization, membership } = await createUserWithMembership(prisma, 'RESIDENT');
    const { user: admin } = await createUserWithMembership(
      prisma,
      'ORGANIZATION_ADMIN',
      organization.id,
    );
    const unitA = await createUnit(prisma, organization.id);
    const unitB = await createUnit(prisma, organization.id);
    const adminToken = await accessTokenFor(app, admin.email);

    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${organization.id}/units/${unitA.id}/residents`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ membershipId: membership.id, relationshipType: 'OWNER' });

    const response = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${organization.id}/units/${unitB.id}/residents`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ membershipId: membership.id, relationshipType: 'TENANT' });

    expect(response.status).toBe(201);
    expect(response.body.units).toHaveLength(2);
  });

  it('removing a resident from a unit is a soft removal — it no longer appears, but history is preserved', async () => {
    const { organization, membership } = await createUserWithMembership(prisma, 'RESIDENT');
    const { user: admin } = await createUserWithMembership(
      prisma,
      'ORGANIZATION_ADMIN',
      organization.id,
    );
    const unit = await createUnit(prisma, organization.id);
    const adminToken = await accessTokenFor(app, admin.email);

    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${organization.id}/units/${unit.id}/residents`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ membershipId: membership.id, relationshipType: 'OWNER' });

    const remove = await request(app.getHttpServer())
      .delete(
        `/api/v1/organizations/${organization.id}/units/${unit.id}/residents/${membership.id}`,
      )
      .set('Authorization', `Bearer ${adminToken}`);
    expect(remove.status).toBe(204);

    const link = await prisma.residentUnitMembership.findUnique({
      where: { unitId_userId: { unitId: unit.id, userId: membership.userId } },
    });
    expect(link?.status).toBe('INACTIVE');

    const detail = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${organization.id}/residents/${membership.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(detail.body.units).toHaveLength(0);
  });

  it('lets a resident see only their own units via GET /me/units', async () => {
    const orgA = await createOrganization(prisma);
    const { user: residentA, membership: membershipA } = await createUserWithMembership(
      prisma,
      'RESIDENT',
      orgA.id,
    );
    const { membership: membershipB } = await createUserWithMembership(prisma, 'RESIDENT', orgA.id);
    const unitA = await createUnit(prisma, orgA.id);
    const unitB = await createUnit(prisma, orgA.id);
    await prisma.residentUnitMembership.create({
      data: {
        organizationId: orgA.id,
        unitId: unitA.id,
        userId: membershipA.userId,
        relationshipType: 'OWNER',
      },
    });
    await prisma.residentUnitMembership.create({
      data: {
        organizationId: orgA.id,
        unitId: unitB.id,
        userId: membershipB.userId,
        relationshipType: 'OWNER',
      },
    });

    const tokenA = await accessTokenFor(app, residentA.email);
    const response = await request(app.getHttpServer())
      .get('/api/v1/me/units')
      .set('Authorization', `Bearer ${tokenA}`);

    expect(response.status).toBe(200);
    expect(response.body).toHaveLength(1);
    expect(response.body[0].unitId).toBe(unitA.id);
  });

  it('includes each community’s invitation limits with /me/units, defaulting when unset', async () => {
    const custom = await createOrganization(prisma);
    const defaults = await createOrganization(prisma);
    await prisma.organizationPolicy.create({
      data: {
        organizationId: custom.id,
        maxInvitationDurationHours: 8,
        allowDayPass: false,
        allowRecurringAccess: false,
      },
    });
    const { user } = await createUserWithMembership(prisma, 'RESIDENT', custom.id);
    await createMembership(prisma, user.id, defaults.id, 'RESIDENT');
    for (const organization of [custom, defaults]) {
      const unit = await createUnit(prisma, organization.id);
      await prisma.residentUnitMembership.create({
        data: {
          organizationId: organization.id,
          unitId: unit.id,
          userId: user.id,
          relationshipType: 'OWNER',
        },
      });
    }

    const response = await request(app.getHttpServer())
      .get('/api/v1/me/units')
      .set('Authorization', `Bearer ${await accessTokenFor(app, user.email)}`);

    expect(response.status).toBe(200);
    const byOrg = new Map(
      (response.body as { organizationId: string; invitationPolicy: unknown }[]).map((unit) => [
        unit.organizationId,
        unit.invitationPolicy,
      ]),
    );
    expect(byOrg.get(custom.id)).toMatchObject({
      maxInvitationDurationHours: 8,
      allowDayPass: false,
      allowRecurringAccess: false,
    });
    expect(byOrg.get(defaults.id)).toEqual({
      maxInvitationDurationHours: 24,
      maxFutureInvitationDays: 14,
      allowDayPass: true,
      allowRecurringAccess: true,
      allowResidentVehiclePlate: true,
      maxRecurringDurationDays: 90,
      maxRecurringVisitsCap: 500,
    });
  });

  it('rejects a resident listing all residents in the organization', async () => {
    const { user, organization } = await createUserWithMembership(prisma, 'RESIDENT');
    const token = await accessTokenFor(app, user.email);

    const response = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${organization.id}/residents`)
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN_ROLE');
  });

  it('a disabled resident membership can no longer authenticate into that access', async () => {
    const { user, organization, membership } = await createUserWithMembership(prisma, 'RESIDENT');
    const { user: admin } = await createUserWithMembership(
      prisma,
      'ORGANIZATION_ADMIN',
      organization.id,
    );
    const adminToken = await accessTokenFor(app, admin.email);

    const disable = await request(app.getHttpServer())
      .patch(`/api/v1/organizations/${organization.id}/residents/${membership.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'DISABLED' });
    expect(disable.status).toBe(200);
    expect(disable.body.status).toBe('DISABLED');

    // The resident's account itself still logs in (User.status is
    // unaffected by a per-org membership disablement) — but they no
    // longer show up as an ACTIVE member of this organization at all,
    // which is what every tenant-scoped query filters on.
    const stillLogsIn = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: TEST_PASSWORD });
    expect(stillLogsIn.status).toBe(200);
    expect(
      stillLogsIn.body.user.memberships.some(
        (m: { organizationId: string }) => m.organizationId === organization.id,
      ),
    ).toBe(false);
  });

  /**
   * Regression coverage for a real bug found live on staging: the
   * activation URL used to be stripped from the response whenever
   * NODE_ENV=production, with no fallback delivery mechanism at all —
   * leaving provisioning completely non-functional there. This suite's
   * NODE_ENV is not 'production', so it could never have caught that
   * specific regression by itself; these tests instead lock in the
   * *replacement* behavior (resend/regenerate) that exists regardless
   * of environment.
   */
  describe('resend activation', () => {
    it("issues a fresh activation link, invalidating the resident's previous one", async () => {
      const { user: admin, organization } = await createUserWithMembership(
        prisma,
        'ORGANIZATION_ADMIN',
      );
      const provision = await request(app.getHttpServer())
        .post(`/api/v1/organizations/${organization.id}/residents`)
        .set('Authorization', `Bearer ${await accessTokenFor(app, admin.email)}`)
        .send({ email: 'resend-test@test.acceso.local', fullName: 'Resend Test' });
      const membershipId = provision.body.membership.membershipId;
      const originalUrl: string = provision.body.activation.activationUrl;

      const resend = await request(app.getHttpServer())
        .post(
          `/api/v1/organizations/${organization.id}/residents/${membershipId}/resend-activation`,
        )
        .set('Authorization', `Bearer ${await accessTokenFor(app, admin.email)}`);

      expect(resend.status).toBe(201);
      expect(resend.body.required).toBe(true);
      expect(resend.body.activationUrl).toMatch(/\/activate\?token=/);
      expect(resend.body.activationUrl).not.toBe(originalUrl);

      const dbUser = await prisma.user.findUniqueOrThrow({
        where: { email: 'resend-test@test.acceso.local' },
      });
      const tokens = await prisma.activationToken.findMany({ where: { userId: dbUser.id } });
      expect(tokens.filter((token) => !token.revokedAt && !token.usedAt)).toHaveLength(1);
      expect(tokens.filter((token) => token.revokedAt)).toHaveLength(1);
    });

    it('rejects resending activation for an already-activated account', async () => {
      // createUserWithMembership's fixture user already has a real
      // password (TEST_PASSWORD) — i.e. already activated.
      const { organization, membership } = await createUserWithMembership(prisma, 'RESIDENT');
      const { user: admin } = await createUserWithMembership(
        prisma,
        'ORGANIZATION_ADMIN',
        organization.id,
      );

      const response = await request(app.getHttpServer())
        .post(
          `/api/v1/organizations/${organization.id}/residents/${membership.id}/resend-activation`,
        )
        .set('Authorization', `Bearer ${await accessTokenFor(app, admin.email)}`);

      expect(response.status).toBe(409);
    });

    it('rejects resend-activation from a non-admin', async () => {
      const { user, organization, membership } = await createUserWithMembership(prisma, 'RESIDENT');
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .post(
          `/api/v1/organizations/${organization.id}/residents/${membership.id}/resend-activation`,
        )
        .set('Authorization', `Bearer ${token}`);

      expect(response.status).toBe(403);
    });
  });
  it.each(['missing', 'other-community', 'inactive'])(
    'rolls back the whole resident creation for a %s house and allows retry',
    async (kind) => {
      const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
      const token = await accessTokenFor(app, user.email);
      let unitId = 'missing-unit';
      if (kind !== 'missing') {
        const targetOrg =
          kind === 'other-community' ? await createOrganization(prisma) : organization;
        const unit = await createUnit(prisma, targetOrg.id);
        unitId = unit.id;
        if (kind === 'inactive')
          await prisma.unit.update({ where: { id: unit.id }, data: { status: 'INACTIVE' } });
      }
      const provider = app.get(DevEmailNotificationProvider);
      provider.reset();
      const body = { email: 'retry-resident@test.acceso.local', fullName: 'Retry Resident' };
      const failed = await request(app.getHttpServer())
        .post(`/api/v1/organizations/${organization.id}/residents`)
        .set('Authorization', `Bearer ${token}`)
        .send({ ...body, unitId, relationshipType: 'OWNER' });
      expect(failed.status).toBe(404);
      expect(await prisma.user.findUnique({ where: { email: body.email } })).toBeNull();
      expect(provider.getCaptured()).toHaveLength(0);
      const retry = await request(app.getHttpServer())
        .post(`/api/v1/organizations/${organization.id}/residents`)
        .set('Authorization', `Bearer ${token}`)
        .send(body);
      expect(retry.status).toBe(201);
      expect(retry.body.membership.units).toEqual([]);
      expect(provider.getCaptured()).toHaveLength(1);
    },
  );
});
