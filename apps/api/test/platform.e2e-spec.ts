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
});
