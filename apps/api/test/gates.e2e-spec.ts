import 'reflect-metadata';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { createTestApp } from './utils/test-app.js';
import { resetDatabase } from './utils/reset-database.js';
import { createGate, createOrganization, createUserWithMembership } from './utils/fixtures.js';
import { accessTokenFor } from './utils/auth.js';

describe('Gates (e2e)', () => {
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

  it('lets an organization admin create a gate', async () => {
    const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
    const token = await accessTokenFor(app, user.email);

    const response = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${organization.id}/gates`)
      .set('Authorization', `Bearer ${token}`)
      .send({ code: 'main', name: 'Entrada Principal' });

    expect(response.status).toBe(201);
    expect(response.body.name).toBe('Entrada Principal');
    expect(response.body.guardCount).toBe(0);
  });

  it('rejects a duplicate gate code within the same organization', async () => {
    const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
    const token = await accessTokenFor(app, user.email);
    await createGate(prisma, organization.id, { code: 'main' });

    const response = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${organization.id}/gates`)
      .set('Authorization', `Bearer ${token}`)
      .send({ code: 'main', name: 'Otra Entrada' });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('CONFLICT');
  });

  it('allows the same gate code in a different organization', async () => {
    const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
    const token = await accessTokenFor(app, user.email);
    const otherOrg = await createOrganization(prisma);
    await createGate(prisma, otherOrg.id, { code: 'main' });

    const response = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${organization.id}/gates`)
      .set('Authorization', `Bearer ${token}`)
      .send({ code: 'main', name: 'Entrada Principal' });

    expect(response.status).toBe(201);
  });

  it('rejects cross-tenant gate access', async () => {
    const { user } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
    const token = await accessTokenFor(app, user.email);
    const otherOrg = await createOrganization(prisma);
    const otherGate = await createGate(prisma, otherOrg.id);

    const list = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${otherOrg.id}/gates`)
      .set('Authorization', `Bearer ${token}`);
    expect(list.status).toBe(403);

    const detail = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${otherOrg.id}/gates/${otherGate.id}`)
      .set('Authorization', `Bearer ${token}`);
    expect(detail.status).toBe(403);
  });

  it('rejects a resident creating a gate', async () => {
    const { user, organization } = await createUserWithMembership(prisma, 'RESIDENT');
    const token = await accessTokenFor(app, user.email);

    const response = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${organization.id}/gates`)
      .set('Authorization', `Bearer ${token}`)
      .send({ code: 'x', name: 'X' });

    expect(response.status).toBe(403);
  });

  it('updates a gate and reflects the new status', async () => {
    const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
    const token = await accessTokenFor(app, user.email);
    const gate = await createGate(prisma, organization.id);

    const response = await request(app.getHttpServer())
      .patch(`/api/v1/organizations/${organization.id}/gates/${gate.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'INACTIVE' });

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('INACTIVE');
  });
});
