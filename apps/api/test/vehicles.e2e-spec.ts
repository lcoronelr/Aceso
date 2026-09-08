import 'reflect-metadata';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { createTestApp } from './utils/test-app.js';
import { resetDatabase } from './utils/reset-database.js';
import { resetRateLimits } from './utils/reset-rate-limits.js';
import {
  createInvitation,
  createOrganization,
  createResidentUnitMembership,
  createResidentWithUnit,
  createUnit,
  createUserWithMembership,
} from './utils/fixtures.js';
import { accessTokenFor } from './utils/auth.js';

describe('Vehicles (e2e)', () => {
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

  describe('admin CRUD', () => {
    it('lets an admin register a vehicle directly', async () => {
      const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .post(`/api/v1/organizations/${organization.id}/vehicles`)
        .set('Authorization', `Bearer ${token}`)
        .send({ plate: 'm-1234', description: 'Contractor van' });

      expect(response.status).toBe(201);
      // Plate is normalized uppercase, matching every other vehiclePlate field in the app.
      expect(response.body.plate).toBe('M-1234');
      expect(response.body.description).toBe('Contractor van');
    });

    it('rejects a duplicate plate within the same organization', async () => {
      const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
      const token = await accessTokenFor(app, user.email);
      await prisma.vehicle.create({ data: { organizationId: organization.id, plate: 'P-100' } });

      const response = await request(app.getHttpServer())
        .post(`/api/v1/organizations/${organization.id}/vehicles`)
        .set('Authorization', `Bearer ${token}`)
        .send({ plate: 'p-100' });

      expect(response.status).toBe(409);
    });

    it("never returns another organization's vehicle", async () => {
      const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
      const token = await accessTokenFor(app, user.email);
      const otherOrg = await createOrganization(prisma, 'Other Org');
      const otherVehicle = await prisma.vehicle.create({
        data: { organizationId: otherOrg.id, plate: 'X-999' },
      });

      const response = await request(app.getHttpServer())
        .get(`/api/v1/organizations/${organization.id}/vehicles/${otherVehicle.id}`)
        .set('Authorization', `Bearer ${token}`);

      expect(response.status).toBe(404);
    });

    it('rejects a non-admin from registering a vehicle', async () => {
      const { user, organization } = await createUserWithMembership(prisma, 'RESIDENT');
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .post(`/api/v1/organizations/${organization.id}/vehicles`)
        .set('Authorization', `Bearer ${token}`)
        .send({ plate: 'R-1' });

      expect(response.status).toBe(403);
    });
  });

  describe('resident self-service', () => {
    it('lets a resident register their own vehicle for a unit they live in', async () => {
      const { organization, unit, user } = await createResidentWithUnit(prisma);
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .post('/api/v1/me/vehicles')
        .set('Authorization', `Bearer ${token}`)
        .send({ unitId: unit.id, plate: 'r-500', description: 'My car' });

      expect(response.status).toBe(201);
      expect(response.body.plate).toBe('R-500');
      expect(response.body.organizationId).toBe(organization.id);

      const mine = await request(app.getHttpServer())
        .get('/api/v1/me/vehicles')
        .set('Authorization', `Bearer ${token}`);
      expect(mine.body).toHaveLength(1);
      expect(mine.body[0].plate).toBe('R-500');
    });

    it("rejects registering a vehicle for a unit the resident doesn't live in", async () => {
      const { user } = await createResidentWithUnit(prisma);
      const token = await accessTokenFor(app, user.email);
      const otherOrg = await createOrganization(prisma, 'Other Org');
      const otherUnit = await prisma.unit.create({
        data: { organizationId: otherOrg.id, code: '1', displayName: 'Unit 1' },
      });

      const response = await request(app.getHttpServer())
        .post('/api/v1/me/vehicles')
        .set('Authorization', `Bearer ${token}`)
        .send({ unitId: otherUnit.id, plate: 'X-1' });

      expect(response.status).toBe(403);
    });

    it('registering the same plate twice for the same resident does not duplicate rows', async () => {
      const { unit, user } = await createResidentWithUnit(prisma);
      const token = await accessTokenFor(app, user.email);

      await request(app.getHttpServer())
        .post('/api/v1/me/vehicles')
        .set('Authorization', `Bearer ${token}`)
        .send({ unitId: unit.id, plate: 'r-500' });
      await request(app.getHttpServer())
        .post('/api/v1/me/vehicles')
        .set('Authorization', `Bearer ${token}`)
        .send({ unitId: unit.id, plate: 'r-500' });

      const vehicleCount = await prisma.vehicle.count({ where: { plate: 'R-500' } });
      const linkCount = await prisma.residentVehicle.count({ where: { userId: user.id } });
      expect(vehicleCount).toBe(1);
      expect(linkCount).toBe(1);
    });
  });

  describe('automatic recognition at visitor registration', () => {
    async function setupInvitation() {
      const { organization, unit, user } = await createResidentWithUnit(prisma);
      const { invitation, rawToken } = await createInvitation(
        prisma,
        organization.id,
        unit.id,
        user.id,
      );
      return { organization, unit, invitation, rawToken, resident: user };
    }

    it('creates a Vehicle and links it to the visitor when they register with a plate', async () => {
      const { organization, rawToken } = await setupInvitation();
      const { user: admin } = await createUserWithMembership(
        prisma,
        'ORGANIZATION_ADMIN',
        organization.id,
      );
      const adminToken = await accessTokenFor(app, admin.email);

      const registration = await request(app.getHttpServer())
        .post(`/api/v1/invitations/${rawToken}/register`)
        .send({
          fullName: 'Visitante Con Carro',
          documentType: 'CEDULA',
          documentNumber: '001-010190-0001A',
          vehiclePlate: 'v-777',
          consentAccepted: true,
        });
      expect(registration.status).toBe(201);

      const vehicle = await prisma.vehicle.findUnique({
        where: { organizationId_plate: { organizationId: organization.id, plate: 'V-777' } },
      });
      expect(vehicle).toBeTruthy();

      const list = await request(app.getHttpServer())
        .get(`/api/v1/organizations/${organization.id}/vehicles`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(list.body.data).toHaveLength(1);
      expect(list.body.data[0]).toMatchObject({ plate: 'V-777', visitorCount: 1 });

      const detail = await request(app.getHttpServer())
        .get(`/api/v1/organizations/${organization.id}/vehicles/${vehicle!.id}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(detail.body.visitors).toHaveLength(1);
      expect(detail.body.visitors[0].fullName).toBe('Visitante Con Carro');
    });

    it('two different visitors arriving with the same plate share one Vehicle row', async () => {
      const { organization, rawToken: token1 } = await setupInvitation();

      // A second, independent resident+unit in the SAME organization, so
      // both invitations' AccessPasses/Visitors are tenant-siblings.
      const { user: resident2 } = await createUserWithMembership(
        prisma,
        'RESIDENT',
        organization.id,
      );
      const unit2 = await createUnit(prisma, organization.id);
      await createResidentUnitMembership(prisma, organization.id, unit2.id, resident2.id);
      const { rawToken: token2 } = await createInvitation(
        prisma,
        organization.id,
        unit2.id,
        resident2.id,
      );

      await request(app.getHttpServer()).post(`/api/v1/invitations/${token1}/register`).send({
        fullName: 'Visitante Uno',
        documentType: 'CEDULA',
        documentNumber: '001-010190-0001A',
        vehiclePlate: 'shared-1',
        consentAccepted: true,
      });
      await request(app.getHttpServer()).post(`/api/v1/invitations/${token2}/register`).send({
        fullName: 'Visitante Dos',
        documentType: 'CEDULA',
        documentNumber: '001-010190-0002B',
        vehiclePlate: 'shared-1',
        consentAccepted: true,
      });

      const vehicles = await prisma.vehicle.findMany({
        where: { organizationId: organization.id, plate: 'SHARED-1' },
      });
      expect(vehicles).toHaveLength(1);

      const links = await prisma.visitorVehicle.count({ where: { vehicleId: vehicles[0]!.id } });
      expect(links).toBe(2);
    });

    it('never creates a Vehicle when no plate is submitted', async () => {
      const { organization, rawToken } = await setupInvitation();

      await request(app.getHttpServer()).post(`/api/v1/invitations/${rawToken}/register`).send({
        fullName: 'Sin Carro',
        documentType: 'CEDULA',
        documentNumber: '001-010190-0003C',
        consentAccepted: true,
      });

      const count = await prisma.vehicle.count({ where: { organizationId: organization.id } });
      expect(count).toBe(0);
    });
  });
});
