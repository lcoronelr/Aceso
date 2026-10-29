import 'reflect-metadata';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { generateSecureToken, hashToken } from '@acceso/security';
import { TERMS_OF_SERVICE_VERSION } from '@acceso/validation';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { DevEmailNotificationProvider } from '../src/notifications/providers/dev-email-notification.provider.js';
import { createTestApp } from './utils/test-app.js';
import { resetDatabase } from './utils/reset-database.js';
import { resetRateLimits } from './utils/reset-rate-limits.js';
import {
  createUser,
  createUserWithMembership,
  createOrganization,
  createMembership,
  createUnit,
  TEST_PASSWORD,
} from './utils/fixtures.js';
import { accessTokenFor } from './utils/auth.js';

describe('Administrator onboarding and scoped activation', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let platformToken: string;
  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  });
  afterAll(async () => {
    await app.close();
  });
  afterEach(() => vi.restoreAllMocks());
  beforeEach(async () => {
    await resetDatabase(prisma);
    await resetRateLimits(app);
    const owner = await createUser(prisma, { platformRole: 'PLATFORM_SUPER_ADMIN' });
    platformToken = await accessTokenFor(app, owner.email);
  });
  async function create(email = 'new.admin@example.test', mode = 'NEW') {
    return request(app.getHttpServer())
      .post('/api/v1/platform/organizations')
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        name: 'New community',
        adminFullName: 'Admin',
        adminEmail: email,
        adminAccountMode: mode,
      });
  }
  function raw(url: string) {
    return new URL(url).searchParams.get('token')!;
  }
  async function activate(token: string, password = TEST_PASSWORD) {
    return request(app.getHttpServer())
      .post('/api/v1/auth/activate')
      .send({ token, password, acceptTerms: true });
  }
  async function list(org: string) {
    return request(app.getHttpServer())
      .get(`/api/v1/platform/organizations/${org}/administrators`)
      .set('Authorization', `Bearer ${platformToken}`);
  }
  async function manage(org: string, membership: string, action: string) {
    return request(app.getHttpServer())
      .post(`/api/v1/platform/organizations/${org}/administrators/${membership}/${action}`)
      .set('Authorization', `Bearer ${platformToken}`);
  }

  it('creates pending access, activates it once, and protects the password from sibling links', async () => {
    const created = await create();
    expect(created.status).toBe(201);
    const org = created.body.organization.id;
    expect((await list(org)).body[0]).toMatchObject({
      status: 'PENDING',
      deliveryStatus: 'DEVELOPMENT',
    });
    const membership = await prisma.organizationMembership.findFirstOrThrow({
      where: { organizationId: org },
    });
    expect(membership.status).toBe('DISABLED');
    const sibling = generateSecureToken();
    await prisma.activationToken.create({
      data: {
        userId: membership.userId,
        membershipId: membership.id,
        tokenHash: hashToken(sibling),
        expiresAt: new Date(Date.now() + 100000),
      },
    });
    const token = raw(created.body.activation.activationUrl);
    for (const acceptTerms of [undefined, false]) {
      const refused = await request(app.getHttpServer())
        .post('/api/v1/auth/activate')
        .send({ token, password: TEST_PASSWORD, acceptTerms });
      expect(refused.status).toBe(400);
    }
    expect((await list(org)).body[0].status).toBe('PENDING');
    expect((await activate(token)).status).toBe(204);
    expect((await list(org)).body[0].status).toBe('ACTIVATED');
    const activationAudit = await prisma.auditEvent.findFirstOrThrow({
      where: { organizationId: org, action: 'USER_ACTIVATED' },
    });
    expect(activationAudit.metadata).toMatchObject({ termsVersion: TERMS_OF_SERVICE_VERSION });
    const before = await prisma.user.findUniqueOrThrow({ where: { id: membership.userId } });
    expect((await activate(token, 'Another-password-123!')).status).toBe(401);
    expect((await activate(sibling, 'Another-password-123!')).status).toBe(401);
    expect(
      (await prisma.user.findUniqueOrThrow({ where: { id: membership.userId } })).passwordHash,
    ).toBe(before.passwordHash);
    const auth = await accessTokenFor(app, before.email);
    expect(
      (
        await request(app.getHttpServer())
          .get(`/api/v1/organizations/${org}/dashboard`)
          .set('Authorization', `Bearer ${auth}`)
      ).status,
    ).toBe(200);
  });

  it('requires an existing account to accept and does not change other memberships or password', async () => {
    const manager = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
    const created = await create(manager.user.email, 'EXISTING');
    expect(created.status).toBe(201);
    const org = created.body.organization.id;
    const token = raw(created.body.activation.activationUrl);
    const managerAuth = await accessTokenFor(app, manager.user.email);
    const api = () => request(app.getHttpServer());
    expect(
      (
        await api()
          .get(`/api/v1/organizations/${org}/dashboard`)
          .set('Authorization', `Bearer ${managerAuth}`)
      ).status,
    ).toBe(403);
    expect((await activate(token, 'Attacker-password-123!')).status).toBe(401);
    expect(
      (
        await api()
          .post('/api/v1/auth/accept-invitation')
          .set('Authorization', `Bearer ${platformToken}`)
          .send({ token })
      ).status,
    ).toBe(401);
    expect(
      (
        await api()
          .post('/api/v1/auth/accept-invitation')
          .set('Authorization', `Bearer ${managerAuth}`)
          .send({ token })
      ).status,
    ).toBe(204);
    const me = await api().get('/api/v1/auth/me').set('Authorization', `Bearer ${managerAuth}`);
    expect(me.body.memberships).toHaveLength(2);
    expect(
      (await prisma.user.findUniqueOrThrow({ where: { id: manager.user.id } })).passwordHash,
    ).toBe(manager.user.passwordHash);
    expect(
      (
        await api()
          .get(`/api/v1/organizations/${org}/dashboard`)
          .set('Authorization', `Bearer ${managerAuth}`)
      ).status,
    ).toBe(200);
    expect(
      (
        await api()
          .get(`/api/v1/organizations/${manager.organization.id}/dashboard`)
          .set('Authorization', `Bearer ${managerAuth}`)
      ).status,
    ).toBe(200);
  });

  it('resends replace old links; revoking invalidates the new link without deleting the community', async () => {
    const created = await create();
    const org = created.body.organization.id;
    const member = (await list(org)).body[0].membershipId;
    const resent = await manage(org, member, 'resend');
    expect(resent.status).toBe(201);
    expect((await activate(raw(created.body.activation.activationUrl))).status).toBe(401);
    expect((await manage(org, member, 'revoke')).status).toBe(201);
    expect((await activate(raw(resent.body.activationUrl))).status).toBe(401);
    expect((await list(org)).body[0].status).toBe('REVOKED');
    expect(await prisma.organization.findUnique({ where: { id: org } })).not.toBeNull();
  });

  it('scope checks reject invitation management with another community or ordinary admin', async () => {
    const created = await create();
    const member = (await list(created.body.organization.id)).body[0].membershipId;
    const other = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
    expect((await manage(other.organization.id, member, 'resend')).status).toBe(404);
    const auth = await accessTokenFor(app, other.user.email);
    expect(
      (
        await request(app.getHttpServer())
          .post(
            `/api/v1/platform/organizations/${created.body.organization.id}/administrators/${member}/revoke`,
          )
          .set('Authorization', `Bearer ${auth}`)
      ).status,
    ).toBe(403);
  });

  it('reports email failure without losing the invitation and can recover by resending', async () => {
    const spy = vi
      .spyOn(app.get(DevEmailNotificationProvider), 'send')
      .mockRejectedValueOnce(new Error('provider unavailable'));
    const created = await create();
    expect(created.status).toBe(201);
    expect(created.body.activation.deliveryStatus).toBe('FAILED');
    const org = created.body.organization.id;
    const rows = await list(org);
    expect(rows.body[0].deliveryStatus).toBe('FAILED');
    spy.mockRestore();
    const resent = await manage(org, rows.body[0].membershipId, 'resend');
    expect(resent.body.deliveryStatus).toBe('DEVELOPMENT');
  });

  it('does not attach an unactivated account to another community or leave an orphan community', async () => {
    await create();
    const count = await prisma.organization.count();
    const again = await create('new.admin@example.test', 'EXISTING');
    expect(again.status).toBe(409);
    expect(await prisma.organization.count()).toBe(count);
    const other = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
    const auth = await accessTokenFor(app, other.user.email);
    const response = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${other.organization.id}/residents`)
      .set('Authorization', `Bearer ${auth}`)
      .send({ email: 'new.admin@example.test', fullName: 'Impersonation' });
    expect(response.status).toBe(409);
  });

  it('rejects legacy cross-community reissuance and disabled account activation', async () => {
    const created = await create();
    const pending = await prisma.user.findUniqueOrThrow({
      where: { email: 'new.admin@example.test' },
    });
    const other = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
    const membership = await createMembership(
      prisma,
      pending.id,
      other.organization.id,
      'RESIDENT',
    );
    const auth = await accessTokenFor(app, other.user.email);
    expect(
      (
        await request(app.getHttpServer())
          .post(
            `/api/v1/organizations/${other.organization.id}/residents/${membership.id}/resend-activation`,
          )
          .set('Authorization', `Bearer ${auth}`)
      ).status,
    ).toBe(409);
    await prisma.user.update({ where: { id: pending.id }, data: { status: 'DISABLED' } });
    expect((await activate(raw(created.body.activation.activationUrl))).status).toBe(401);
  });

  it('rejects invitations to a missing community without creating an account', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/platform/organizations/missing-community/administrators')
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        adminEmail: 'missing-community@example.test',
        adminFullName: 'Admin',
        adminAccountMode: 'NEW',
      });
    expect(response.status).toBe(404);
    expect(
      await prisma.user.findUnique({ where: { email: 'missing-community@example.test' } }),
    ).toBeNull();
  });

  it('preserves a created invitation when email-status persistence fails', async () => {
    const update = vi
      .spyOn(prisma.activationToken, 'update')
      .mockRejectedValueOnce(new Error('temporary database failure'));
    const created = await create();
    update.mockRestore();
    expect(created.status).toBe(201);
    expect(created.body.activation.deliveryStatus).toBe('PENDING');
    expect((await list(created.body.organization.id)).body[0].deliveryStatus).toBe('PENDING');
    expect((await activate(raw(created.body.activation.activationUrl))).status).toBe(204);
  });

  it('only allows one concurrent activation', async () => {
    const created = await create();
    const token = raw(created.body.activation.activationUrl);
    const attempts = await Promise.all([activate(token), activate(token)]);
    expect(attempts.map((r) => r.status).sort()).toEqual([204, 401]);
  });

  it('rejects expired links and lists their expiry', async () => {
    const created = await create();
    const token = raw(created.body.activation.activationUrl);
    await prisma.activationToken.update({
      where: { tokenHash: hashToken(token) },
      data: { expiresAt: new Date(0) },
    });
    expect((await activate(token)).status).toBe(401);
    expect((await list(created.body.organization.id)).body[0].status).toBe('EXPIRED');
  });

  it('does not expose homes from a disabled community membership', async () => {
    const resident = await createUserWithMembership(prisma, 'RESIDENT');
    const unit = await createUnit(prisma, resident.organization.id);
    await prisma.residentUnitMembership.create({
      data: {
        userId: resident.user.id,
        unitId: unit.id,
        organizationId: resident.organization.id,
        relationshipType: 'OWNER',
      },
    });
    await prisma.organizationMembership.update({
      where: { id: resident.membership.id },
      data: { status: 'DISABLED' },
    });
    const other = await createOrganization(prisma);
    await createMembership(prisma, resident.user.id, other.id, 'RESIDENT');
    const auth = await accessTokenFor(app, resident.user.email);
    expect(
      (
        await request(app.getHttpServer())
          .get('/api/v1/me/units')
          .set('Authorization', `Bearer ${auth}`)
      ).body,
    ).toEqual([]);
  });
});
