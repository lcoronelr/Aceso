import 'reflect-metadata';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { createTestApp } from './utils/test-app.js';
import { resetDatabase } from './utils/reset-database.js';
import { createGate, createOrganization, createUserWithMembership } from './utils/fixtures.js';
import { accessTokenFor } from './utils/auth.js';

describe('Guards (e2e)', () => {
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

  it('lets an admin provision a guard with an activation URL', async () => {
    const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
    const token = await accessTokenFor(app, user.email);

    const response = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${organization.id}/guards`)
      .set('Authorization', `Bearer ${token}`)
      .send({ email: 'newguard@test.acceso.local', fullName: 'New Guard' });

    expect(response.status).toBe(201);
    expect(response.body.membership.email).toBe('newguard@test.acceso.local');
    expect(response.body.activation.required).toBe(true);
  });

  it('assigns a guard to a gate', async () => {
    const { organization, membership } = await createUserWithMembership(prisma, 'SECURITY_GUARD');
    const { user: admin } = await createUserWithMembership(
      prisma,
      'ORGANIZATION_ADMIN',
      organization.id,
    );
    const gate = await createGate(prisma, organization.id);
    const adminToken = await accessTokenFor(app, admin.email);

    const response = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${organization.id}/gates/${gate.id}/guards`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ membershipId: membership.id });

    expect(response.status).toBe(201);
    expect(response.body.gates).toHaveLength(1);
    expect(response.body.gates[0].gateId).toBe(gate.id);
  });

  it('assigns a guard to multiple gates', async () => {
    const { organization, membership } = await createUserWithMembership(prisma, 'SECURITY_GUARD');
    const { user: admin } = await createUserWithMembership(
      prisma,
      'ORGANIZATION_ADMIN',
      organization.id,
    );
    const gateA = await createGate(prisma, organization.id);
    const gateB = await createGate(prisma, organization.id);
    const adminToken = await accessTokenFor(app, admin.email);

    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${organization.id}/gates/${gateA.id}/guards`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ membershipId: membership.id });

    const response = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${organization.id}/gates/${gateB.id}/guards`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ membershipId: membership.id });

    expect(response.status).toBe(201);
    expect(response.body.gates).toHaveLength(2);
  });

  it('rejects assigning a non-guard membership (e.g. a resident) to a gate', async () => {
    const { organization, membership } = await createUserWithMembership(prisma, 'RESIDENT');
    const { user: admin } = await createUserWithMembership(
      prisma,
      'ORGANIZATION_ADMIN',
      organization.id,
    );
    const gate = await createGate(prisma, organization.id);
    const adminToken = await accessTokenFor(app, admin.email);

    const response = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${organization.id}/gates/${gate.id}/guards`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ membershipId: membership.id });

    expect(response.status).toBe(404);
  });

  it('rejects a cross-tenant guard/gate assignment', async () => {
    const { organization, membership } = await createUserWithMembership(prisma, 'SECURITY_GUARD');
    const { user: admin } = await createUserWithMembership(
      prisma,
      'ORGANIZATION_ADMIN',
      organization.id,
    );
    const otherOrg = await createOrganization(prisma);
    const otherGate = await createGate(prisma, otherOrg.id);
    const adminToken = await accessTokenFor(app, admin.email);

    const response = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${organization.id}/gates/${otherGate.id}/guards`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ membershipId: membership.id });

    expect(response.status).toBe(404);
  });

  it('lets a guard retrieve only their own assigned gates via GET /me/gates', async () => {
    const org = await createOrganization(prisma);
    const { user: guardA, membership: membershipA } = await createUserWithMembership(
      prisma,
      'SECURITY_GUARD',
      org.id,
    );
    const { membership: membershipB } = await createUserWithMembership(
      prisma,
      'SECURITY_GUARD',
      org.id,
    );
    const gateA = await createGate(prisma, org.id);
    const gateB = await createGate(prisma, org.id);
    await prisma.guardGateAssignment.create({
      data: { organizationId: org.id, membershipId: membershipA.id, gateId: gateA.id },
    });
    await prisma.guardGateAssignment.create({
      data: { organizationId: org.id, membershipId: membershipB.id, gateId: gateB.id },
    });

    const tokenA = await accessTokenFor(app, guardA.email);
    const response = await request(app.getHttpServer())
      .get('/api/v1/me/gates')
      .set('Authorization', `Bearer ${tokenA}`);

    expect(response.status).toBe(200);
    expect(response.body).toHaveLength(1);
    expect(response.body[0].gateId).toBe(gateA.id);
  });

  it('rejects a guard from creating gates or listing all guards', async () => {
    const { user, organization } = await createUserWithMembership(prisma, 'SECURITY_GUARD');
    const token = await accessTokenFor(app, user.email);

    const createGateResponse = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${organization.id}/gates`)
      .set('Authorization', `Bearer ${token}`)
      .send({ code: 'x', name: 'X' });
    expect(createGateResponse.status).toBe(403);

    const listGuardsResponse = await request(app.getHttpServer())
      .get(`/api/v1/organizations/${organization.id}/guards`)
      .set('Authorization', `Bearer ${token}`);
    expect(listGuardsResponse.status).toBe(403);
  });

  it('removing a guard from a gate is a soft removal', async () => {
    const { organization, membership } = await createUserWithMembership(prisma, 'SECURITY_GUARD');
    const { user: admin } = await createUserWithMembership(
      prisma,
      'ORGANIZATION_ADMIN',
      organization.id,
    );
    const gate = await createGate(prisma, organization.id);
    const adminToken = await accessTokenFor(app, admin.email);

    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${organization.id}/gates/${gate.id}/guards`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ membershipId: membership.id });

    const remove = await request(app.getHttpServer())
      .delete(`/api/v1/organizations/${organization.id}/gates/${gate.id}/guards/${membership.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(remove.status).toBe(204);

    const link = await prisma.guardGateAssignment.findUnique({
      where: { membershipId_gateId: { membershipId: membership.id, gateId: gate.id } },
    });
    expect(link?.status).toBe('INACTIVE');
  });
});
