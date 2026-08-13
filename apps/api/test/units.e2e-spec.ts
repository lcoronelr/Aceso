import 'reflect-metadata';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { createTestApp } from './utils/test-app.js';
import { resetDatabase } from './utils/reset-database.js';
import { createOrganization, createUnit, createUserWithMembership } from './utils/fixtures.js';
import { accessTokenFor } from './utils/auth.js';

describe('Units (e2e)', () => {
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

  it('lets an organization admin create a unit in their own organization', async () => {
    const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
    const token = await accessTokenFor(app, user.email);

    const response = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${organization.id}/units`)
      .set('Authorization', `Bearer ${token}`)
      .send({ code: '34', displayName: 'Casa 34' });

    expect(response.status).toBe(201);
    expect(response.body.code).toBe('34');
    expect(response.body.displayName).toBe('Casa 34');
    expect(response.body.status).toBe('ACTIVE');
    expect(response.body.residentCount).toBe(0);
  });

  it('rejects a duplicate unit code within the same organization', async () => {
    const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
    const token = await accessTokenFor(app, user.email);
    await createUnit(prisma, organization.id, { code: '34' });

    const response = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${organization.id}/units`)
      .set('Authorization', `Bearer ${token}`)
      .send({ code: '34', displayName: 'Casa 34 Duplicada' });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('CONFLICT');
  });

  it('allows the same unit code in a different organization', async () => {
    const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
    const token = await accessTokenFor(app, user.email);
    const otherOrg = await createOrganization(prisma);
    await createUnit(prisma, otherOrg.id, { code: '34' });

    const response = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${organization.id}/units`)
      .set('Authorization', `Bearer ${token}`)
      .send({ code: '34', displayName: 'Casa 34' });

    expect(response.status).toBe(201);
  });

  it("denies an organization admin access to another org's unit (list, detail, update)", async () => {
    const { user } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
    const token = await accessTokenFor(app, user.email);
    const otherOrg = await createOrganization(prisma);
    const otherUnit = await createUnit(prisma, otherOrg.id);

    const list = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${otherOrg.id}/units`)
      .set('Authorization', `Bearer ${token}`);
    expect(list.status).toBe(403);
    expect(list.body.error.code).toBe('FORBIDDEN_TENANT');

    const detail = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${otherOrg.id}/units/${otherUnit.id}`)
      .set('Authorization', `Bearer ${token}`);
    expect(detail.status).toBe(403);

    const update = await request(app.getHttpServer())
      .patch(`/api/v1/organizations/${otherOrg.id}/units/${otherUnit.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ displayName: 'Hijacked' });
    expect(update.status).toBe(403);
  });

  it("returns 404 for a unit id that belongs to another organization, even via the caller's own org path", async () => {
    const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
    const token = await accessTokenFor(app, user.email);
    const otherOrg = await createOrganization(prisma);
    const otherUnit = await createUnit(prisma, otherOrg.id);

    // Caller IS an admin of `organization` (guard passes), but the unit id
    // belongs to otherOrg — the service-level tenant-scoped query must
    // still reject this, proving there's no "fetch by id alone" path.
    const response = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${organization.id}/units/${otherUnit.id}`)
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(404);
  });

  it('rejects a resident creating a unit', async () => {
    const { user, organization } = await createUserWithMembership(prisma, 'RESIDENT');
    const token = await accessTokenFor(app, user.email);

    const response = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${organization.id}/units`)
      .set('Authorization', `Bearer ${token}`)
      .send({ code: '99', displayName: 'Casa 99' });

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN_ROLE');
  });

  it('rejects a guard creating a unit', async () => {
    const { user, organization } = await createUserWithMembership(prisma, 'SECURITY_GUARD');
    const token = await accessTokenFor(app, user.email);

    const response = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${organization.id}/units`)
      .set('Authorization', `Bearer ${token}`)
      .send({ code: '99', displayName: 'Casa 99' });

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN_ROLE');
  });

  it('supports search and status filtering with pagination metadata', async () => {
    const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
    const token = await accessTokenFor(app, user.email);
    await createUnit(prisma, organization.id, { code: '12', displayName: 'Casa 12' });
    await createUnit(prisma, organization.id, { code: '34', displayName: 'Casa 34' });

    const response = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${organization.id}/units?search=Casa%2034&limit=10&page=1`)
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body.data).toHaveLength(1);
    expect(response.body.data[0].code).toBe('34');
    expect(response.body.pagination).toEqual({ page: 1, limit: 10, total: 1, totalPages: 1 });
  });

  it('caps the page size at 100', async () => {
    const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
    const token = await accessTokenFor(app, user.email);

    const response = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${organization.id}/units?limit=1000`)
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(400);
  });
});
