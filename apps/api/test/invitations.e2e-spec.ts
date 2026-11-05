import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { createTestApp } from './utils/test-app.js';
import { resetDatabase } from './utils/reset-database.js';
import {
  createInvitation,
  createOrganization,
  createResidentUnitMembership,
  createResidentWithUnit,
  createUnit,
  createUserWithMembership,
  setupGateAndPass,
} from './utils/fixtures.js';
import { accessTokenFor } from './utils/auth.js';

function iso(hoursFromNow: number): string {
  return new Date(Date.now() + hoursFromNow * 60 * 60 * 1000).toISOString();
}

describe('Invitations (e2e)', () => {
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

  describe('creation', () => {
    it('lets a resident create an invitation for their own active unit', async () => {
      const { user, unit } = await createResidentWithUnit(prisma);
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .post('/api/v1/me/invitations')
        .set('Authorization', `Bearer ${token}`)
        .send({
          unitId: unit.id,
          visitorName: 'Juan Perez',
          type: 'SINGLE_USE',
          validFrom: iso(1),
          validUntil: iso(2),
        });

      expect(response.status).toBe(201);
      expect(response.body.invitation.unitId).toBe(unit.id);
      expect(response.body.invitation.status).toBe('NOT_ACTIVE_YET');
      expect(response.body.invitation.maxUses).toBe(1);
      expect(response.body.shareUrl).toMatch(/\/i\//);
      expect(response.body.invitation.registrationTokenHash).toBeUndefined();
    });

    it('lets a resident with multiple units choose which one to invite for', async () => {
      const organization = await createOrganization(prisma);
      const { user } = await createUserWithMembership(prisma, 'RESIDENT', organization.id);
      const unitA = await createUnit(prisma, organization.id);
      const unitB = await createUnit(prisma, organization.id);
      await createResidentUnitMembership(prisma, organization.id, unitA.id, user.id);
      await createResidentUnitMembership(prisma, organization.id, unitB.id, user.id);
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .post('/api/v1/me/invitations')
        .set('Authorization', `Bearer ${token}`)
        .send({
          unitId: unitB.id,
          visitorName: 'Visitor B',
          type: 'SINGLE_USE',
          validFrom: iso(1),
          validUntil: iso(2),
        });

      expect(response.status).toBe(201);
      expect(response.body.invitation.unitId).toBe(unitB.id);
    });

    it("rejects creating an invitation for a unit the resident isn't linked to", async () => {
      const organization = await createOrganization(prisma);
      const { user } = await createUserWithMembership(prisma, 'RESIDENT', organization.id);
      const unrelatedUnit = await createUnit(prisma, organization.id);
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .post('/api/v1/me/invitations')
        .set('Authorization', `Bearer ${token}`)
        .send({
          unitId: unrelatedUnit.id,
          visitorName: 'Visitor',
          type: 'SINGLE_USE',
          validFrom: iso(1),
          validUntil: iso(2),
        });

      expect(response.status).toBe(403);
    });

    it('rejects a cross-tenant invitation (unit belongs to a different organization)', async () => {
      const { user } = await createResidentWithUnit(prisma);
      const otherOrg = await createOrganization(prisma);
      const otherOrgUnit = await createUnit(prisma, otherOrg.id);
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .post('/api/v1/me/invitations')
        .set('Authorization', `Bearer ${token}`)
        .send({
          unitId: otherOrgUnit.id,
          visitorName: 'Visitor',
          type: 'SINGLE_USE',
          validFrom: iso(1),
          validUntil: iso(2),
        });

      expect(response.status).toBe(403);
    });

    it('rejects creation when the resident-unit membership is INACTIVE', async () => {
      const organization = await createOrganization(prisma);
      const { user } = await createUserWithMembership(prisma, 'RESIDENT', organization.id);
      const unit = await createUnit(prisma, organization.id);
      await createResidentUnitMembership(prisma, organization.id, unit.id, user.id, {
        status: 'INACTIVE',
      });
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .post('/api/v1/me/invitations')
        .set('Authorization', `Bearer ${token}`)
        .send({
          unitId: unit.id,
          visitorName: 'Visitor',
          type: 'SINGLE_USE',
          validFrom: iso(1),
          validUntil: iso(2),
        });

      expect(response.status).toBe(403);
    });

    it('rejects creation when the unit itself is INACTIVE', async () => {
      const { user, organization, unit } = await createResidentWithUnit(prisma);
      await prisma.unit.update({ where: { id: unit.id }, data: { status: 'INACTIVE' } });
      const token = await accessTokenFor(app, user.email);
      void organization;

      const response = await request(app.getHttpServer())
        .post('/api/v1/me/invitations')
        .set('Authorization', `Bearer ${token}`)
        .send({
          unitId: unit.id,
          visitorName: 'Visitor',
          type: 'SINGLE_USE',
          validFrom: iso(1),
          validUntil: iso(2),
        });

      expect(response.status).toBe(403);
    });

    it('rejects a SECURITY_GUARD creating an invitation', async () => {
      const { user, organization } = await createUserWithMembership(prisma, 'SECURITY_GUARD');
      const unit = await createUnit(prisma, organization.id);
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .post('/api/v1/me/invitations')
        .set('Authorization', `Bearer ${token}`)
        .send({
          unitId: unit.id,
          visitorName: 'Visitor',
          type: 'SINGLE_USE',
          validFrom: iso(1),
          validUntil: iso(2),
        });

      expect(response.status).toBe(403);
    });

    it('rejects an ORGANIZATION_ADMIN creating an invitation via the resident endpoint', async () => {
      const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
      const unit = await createUnit(prisma, organization.id);
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .post('/api/v1/me/invitations')
        .set('Authorization', `Bearer ${token}`)
        .send({
          unitId: unit.id,
          visitorName: 'Visitor',
          type: 'SINGLE_USE',
          validFrom: iso(1),
          validUntil: iso(2),
        });

      expect(response.status).toBe(403);
    });

    it('rejects an invalid validity range (validUntil before validFrom)', async () => {
      const { user, unit } = await createResidentWithUnit(prisma);
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .post('/api/v1/me/invitations')
        .set('Authorization', `Bearer ${token}`)
        .send({
          unitId: unit.id,
          visitorName: 'Visitor',
          type: 'SINGLE_USE',
          validFrom: iso(2),
          validUntil: iso(1),
        });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('rejects an invitation exceeding the organization policy max duration', async () => {
      const { user, organization, unit } = await createResidentWithUnit(prisma);
      await prisma.organizationPolicy.create({
        data: { organizationId: organization.id, maxInvitationDurationHours: 2 },
      });
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .post('/api/v1/me/invitations')
        .set('Authorization', `Bearer ${token}`)
        .send({
          unitId: unit.id,
          visitorName: 'Visitor',
          type: 'DAY_PASS',
          validFrom: iso(1),
          validUntil: iso(10),
        });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('INVITATION_POLICY_VIOLATION');
    });

    it('rejects an invitation scheduled too far in the future', async () => {
      const { user, organization, unit } = await createResidentWithUnit(prisma);
      await prisma.organizationPolicy.create({
        data: { organizationId: organization.id, maxFutureInvitationDays: 1 },
      });
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .post('/api/v1/me/invitations')
        .set('Authorization', `Bearer ${token}`)
        .send({
          unitId: unit.id,
          visitorName: 'Visitor',
          type: 'SINGLE_USE',
          validFrom: iso(24 * 10),
          validUntil: iso(24 * 10 + 1),
        });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('INVITATION_POLICY_VIOLATION');
    });

    it('rejects a DAY_PASS when the organization policy disallows it', async () => {
      const { user, organization, unit } = await createResidentWithUnit(prisma);
      await prisma.organizationPolicy.create({
        data: { organizationId: organization.id, allowDayPass: false },
      });
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .post('/api/v1/me/invitations')
        .set('Authorization', `Bearer ${token}`)
        .send({
          unitId: unit.id,
          visitorName: 'Visitor',
          type: 'DAY_PASS',
          validFrom: iso(1),
          validUntil: iso(2),
        });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('INVITATION_POLICY_VIOLATION');
    });

    it('rejects a vehicle plate when the organization policy disallows it', async () => {
      const { user, organization, unit } = await createResidentWithUnit(prisma);
      await prisma.organizationPolicy.create({
        data: { organizationId: organization.id, allowResidentVehiclePlate: false },
      });
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .post('/api/v1/me/invitations')
        .set('Authorization', `Bearer ${token}`)
        .send({
          unitId: unit.id,
          visitorName: 'Visitor',
          vehiclePlate: 'M-1234',
          type: 'SINGLE_USE',
          validFrom: iso(1),
          validUntil: iso(2),
        });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('INVITATION_POLICY_VIOLATION');
    });

    it('creates a RECURRING invitation with its schedule attached', async () => {
      const { user, unit } = await createResidentWithUnit(prisma);
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .post('/api/v1/me/invitations')
        .set('Authorization', `Bearer ${token}`)
        .send({
          unitId: unit.id,
          visitorName: 'Recurring Visitor',
          type: 'RECURRING',
          validFrom: iso(1),
          validUntil: iso(24 * 30),
          recurrence: {
            daysOfWeek: [1, 3, 5],
            startTime: '07:00',
            endTime: '16:00',
            maxVisits: 40,
          },
        });

      expect(response.status).toBe(201);
      expect(response.body.invitation.type).toBe('RECURRING');
      expect(response.body.invitation.recurrence).toEqual({
        daysOfWeek: [1, 3, 5],
        startTime: '07:00',
        endTime: '16:00',
        maxVisits: 40,
      });
      // RECURRING never uses the SINGLE_USE `maxUses = 1` shortcut —
      // total-visit limiting is maxVisits' job, copied onto the pass's
      // own maxUses only at registration time.
      expect(response.body.invitation.maxUses).toBeNull();

      const row = await prisma.invitation.findUniqueOrThrow({
        where: { id: response.body.invitation.id },
        include: { recurrenceRule: true },
      });
      expect(row.recurrenceRule?.daysOfWeek).toEqual([1, 3, 5]);
    });

    it('rejects a RECURRING invitation missing its recurrence schedule', async () => {
      const { user, unit } = await createResidentWithUnit(prisma);
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .post('/api/v1/me/invitations')
        .set('Authorization', `Bearer ${token}`)
        .send({
          unitId: unit.id,
          visitorName: 'Visitor',
          type: 'RECURRING',
          validFrom: iso(1),
          validUntil: iso(24 * 30),
        });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('rejects a recurrence schedule on a non-RECURRING invitation', async () => {
      const { user, unit } = await createResidentWithUnit(prisma);
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .post('/api/v1/me/invitations')
        .set('Authorization', `Bearer ${token}`)
        .send({
          unitId: unit.id,
          visitorName: 'Visitor',
          type: 'SINGLE_USE',
          validFrom: iso(1),
          validUntil: iso(2),
          recurrence: { daysOfWeek: [1], startTime: '07:00', endTime: '16:00' },
        });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('rejects a RECURRING invitation when the organization policy disallows it', async () => {
      const { user, organization, unit } = await createResidentWithUnit(prisma);
      await prisma.organizationPolicy.create({
        data: { organizationId: organization.id, allowRecurringAccess: false },
      });
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .post('/api/v1/me/invitations')
        .set('Authorization', `Bearer ${token}`)
        .send({
          unitId: unit.id,
          visitorName: 'Visitor',
          type: 'RECURRING',
          validFrom: iso(1),
          validUntil: iso(24 * 30),
          recurrence: { daysOfWeek: [1], startTime: '07:00', endTime: '16:00' },
        });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('INVITATION_POLICY_VIOLATION');
    });

    it('rejects a RECURRING invitation whose outer range exceeds maxRecurringDurationDays', async () => {
      const { user, organization, unit } = await createResidentWithUnit(prisma);
      await prisma.organizationPolicy.create({
        data: { organizationId: organization.id, maxRecurringDurationDays: 5 },
      });
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .post('/api/v1/me/invitations')
        .set('Authorization', `Bearer ${token}`)
        .send({
          unitId: unit.id,
          visitorName: 'Visitor',
          type: 'RECURRING',
          validFrom: iso(1),
          validUntil: iso(24 * 30),
          recurrence: { daysOfWeek: [1], startTime: '07:00', endTime: '16:00' },
        });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('INVITATION_POLICY_VIOLATION');
    });

    it('rejects a RECURRING invitation whose maxVisits exceeds maxRecurringVisitsCap', async () => {
      const { user, organization, unit } = await createResidentWithUnit(prisma);
      await prisma.organizationPolicy.create({
        data: { organizationId: organization.id, maxRecurringVisitsCap: 10 },
      });
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .post('/api/v1/me/invitations')
        .set('Authorization', `Bearer ${token}`)
        .send({
          unitId: unit.id,
          visitorName: 'Visitor',
          type: 'RECURRING',
          validFrom: iso(1),
          validUntil: iso(24 * 30),
          recurrence: { daysOfWeek: [1], startTime: '07:00', endTime: '16:00', maxVisits: 500 },
        });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('INVITATION_POLICY_VIOLATION');
    });

    it('rejects exceeding the max-active-invitations-per-resident policy', async () => {
      const { user, organization, unit } = await createResidentWithUnit(prisma);
      await prisma.organizationPolicy.create({
        data: { organizationId: organization.id, maxActiveInvitationsPerResident: 1 },
      });
      await createInvitation(prisma, organization.id, unit.id, user.id);
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .post('/api/v1/me/invitations')
        .set('Authorization', `Bearer ${token}`)
        .send({
          unitId: unit.id,
          visitorName: 'One Too Many',
          type: 'SINGLE_USE',
          validFrom: iso(1),
          validUntil: iso(2),
        });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('INVITATION_POLICY_VIOLATION');
    });
  });

  describe('tokens', () => {
    it('stores only a hash, never the raw token', async () => {
      const { user, unit } = await createResidentWithUnit(prisma);
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .post('/api/v1/me/invitations')
        .set('Authorization', `Bearer ${token}`)
        .send({
          unitId: unit.id,
          visitorName: 'Visitor',
          type: 'SINGLE_USE',
          validFrom: iso(1),
          validUntil: iso(2),
        });

      const shareUrl = response.body.shareUrl as string;
      const rawToken = shareUrl.split('/i/')[1] ?? '';
      expect(rawToken.length).toBeGreaterThanOrEqual(32);

      const row = await prisma.invitation.findUniqueOrThrow({
        where: { id: response.body.invitation.id },
      });
      expect(row.registrationTokenHash).not.toBe(rawToken);
      expect(row.registrationTokenHash).toHaveLength(64); // SHA-256 hex
    });

    it('resolves a valid token with minimal, safe details', async () => {
      const { organization, user, unit } = await createResidentWithUnit(prisma);
      await prisma.organization.update({
        where: { id: organization.id },
        data: { contactEmail: 'admin@community.test', contactPhone: '+505 8888 0000' },
      });
      const { rawToken } = await createInvitation(prisma, organization.id, unit.id, user.id, {
        validFrom: new Date(Date.now() - 60_000),
        validUntil: new Date(Date.now() + 60 * 60_000),
      });

      const response = await request(app.getHttpServer()).get(
        `/api/v1/invitations/resolve/${rawToken}`,
      );

      expect(response.status).toBe(200);
      expect(response.body.state).toBe('VALID');
      expect(response.body.organizationName).toBe(organization.name);
      // Shown in the privacy notice as the channel for exercising data rights.
      expect(response.body.organizationContactEmail).toBe('admin@community.test');
      expect(response.body.organizationContactPhone).toBe('+505 8888 0000');
      expect(response.body.unitLabel).toBe(unit.displayName);
      expect(response.body.id).toBeUndefined();
      // Phase 5: visitorName is now returned as resident-provided
      // registration-form context (never a verified identity) — see
      // docs/security.md "Registration policy disclosure."
      expect(response.body.visitorName).toBe('Test Visitor');
      expect(response.body.registration).toEqual({
        requireVisitorDocument: true,
        requireVisitorDateOfBirth: false,
        requireVisitorPhone: false,
        allowVehiclePlate: true,
      });
    });

    it('returns the resident-entered phone for prefill only when the community requires one', async () => {
      const { organization, user, unit } = await createResidentWithUnit(prisma);
      const { rawToken, invitation } = await createInvitation(
        prisma,
        organization.id,
        unit.id,
        user.id,
      );
      await prisma.invitation.update({
        where: { id: invitation.id },
        data: { visitorPhone: '+505 8123 4567' },
      });
      const resolve = () =>
        request(app.getHttpServer()).get(`/api/v1/invitations/resolve/${rawToken}`);

      const notRequired = await resolve();
      expect(notRequired.body).not.toHaveProperty('visitorPhone');

      await prisma.organizationPolicy.create({
        data: { organizationId: organization.id, requireVisitorPhone: true },
      });
      const required = await resolve();
      expect(required.body.registration.requireVisitorPhone).toBe(true);
      expect(required.body.visitorPhone).toBe('+505 8123 4567');
    });

    it('returns INVALID for a random, never-issued token', async () => {
      const response = await request(app.getHttpServer()).get(
        '/api/v1/invitations/resolve/totally-made-up-token-value',
      );
      expect(response.status).toBe(200);
      expect(response.body.state).toBe('INVALID');
      expect(response.body.organizationName).toBeUndefined();
    });

    it('returns INVALID for a malformed/empty-ish token cheaply', async () => {
      const response = await request(app.getHttpServer()).get(
        '/api/v1/invitations/resolve/%20%20%20',
      );
      expect(response.status).toBe(200);
      expect(response.body.state).toBe('INVALID');
    });

    it('returns EXPIRED for a token past its registrationTokenExpiresAt', async () => {
      const { organization, user, unit } = await createResidentWithUnit(prisma);
      const { rawToken } = await createInvitation(prisma, organization.id, unit.id, user.id, {
        validFrom: new Date(Date.now() - 2 * 60 * 60_000),
        validUntil: new Date(Date.now() - 60 * 60_000),
        registrationTokenExpiresAt: new Date(Date.now() - 60 * 60_000),
      });

      const response = await request(app.getHttpServer()).get(
        `/api/v1/invitations/resolve/${rawToken}`,
      );
      expect(response.status).toBe(200);
      expect(response.body.state).toBe('EXPIRED');
    });

    it('returns REVOKED for a revoked invitation', async () => {
      const { organization, user, unit } = await createResidentWithUnit(prisma);
      const { rawToken } = await createInvitation(prisma, organization.id, unit.id, user.id, {
        status: 'REVOKED',
        revokedAt: new Date(),
        revokedByUserId: user.id,
      });

      const response = await request(app.getHttpServer()).get(
        `/api/v1/invitations/resolve/${rawToken}`,
      );
      expect(response.status).toBe(200);
      expect(response.body.state).toBe('REVOKED');
    });

    it("never exposes the creating resident's identity or another tenant's internals", async () => {
      const { organization, user, unit } = await createResidentWithUnit(prisma);
      const { rawToken } = await createInvitation(prisma, organization.id, unit.id, user.id);

      const response = await request(app.getHttpServer()).get(
        `/api/v1/invitations/resolve/${rawToken}`,
      );
      const body = JSON.stringify(response.body);
      expect(body).not.toContain(user.email);
      expect(body).not.toContain(user.id);
      expect(body).not.toContain(organization.id);
      expect(body).not.toContain(unit.id);
    });
  });

  describe('list / detail', () => {
    it("lists only the resident's own invitations", async () => {
      const { organization, user, unit } = await createResidentWithUnit(prisma);
      const { user: otherResident } = await createUserWithMembership(
        prisma,
        'RESIDENT',
        organization.id,
      );
      await createInvitation(prisma, organization.id, unit.id, user.id);
      await createInvitation(prisma, organization.id, unit.id, otherResident.id);

      const token = await accessTokenFor(app, user.email);
      const response = await request(app.getHttpServer())
        .get('/api/v1/me/invitations')
        .set('Authorization', `Bearer ${token}`);

      expect(response.status).toBe(200);
      expect(response.body.data).toHaveLength(1);
      expect(response.body.pagination.total).toBe(1);
    });

    it("cannot retrieve another resident's invitation by id", async () => {
      const { organization, user, unit } = await createResidentWithUnit(prisma);
      const { user: otherResident } = await createUserWithMembership(
        prisma,
        'RESIDENT',
        organization.id,
      );
      const { invitation } = await createInvitation(prisma, organization.id, unit.id, user.id);
      const otherToken = await accessTokenFor(app, otherResident.email);

      const response = await request(app.getHttpServer())
        .get(`/api/v1/me/invitations/${invitation.id}`)
        .set('Authorization', `Bearer ${otherToken}`);

      expect(response.status).toBe(404);
    });

    it('paginates results', async () => {
      const { organization, user, unit } = await createResidentWithUnit(prisma);
      for (let i = 0; i < 5; i += 1) {
        await createInvitation(prisma, organization.id, unit.id, user.id);
      }
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .get('/api/v1/me/invitations?page=1&limit=2')
        .set('Authorization', `Bearer ${token}`);

      expect(response.status).toBe(200);
      expect(response.body.data).toHaveLength(2);
      expect(response.body.pagination).toEqual({ page: 1, limit: 2, total: 5, totalPages: 3 });
    });

    it('filters by effective status', async () => {
      const { organization, user, unit } = await createResidentWithUnit(prisma);
      await createInvitation(prisma, organization.id, unit.id, user.id, {
        validFrom: new Date(Date.now() - 2 * 60 * 60_000),
        validUntil: new Date(Date.now() - 60 * 60_000),
      });
      await createInvitation(prisma, organization.id, unit.id, user.id, {
        validFrom: new Date(Date.now() - 60_000),
        validUntil: new Date(Date.now() + 60 * 60_000),
      });
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .get('/api/v1/me/invitations?status=EXPIRED')
        .set('Authorization', `Bearer ${token}`);

      expect(response.status).toBe(200);
      expect(response.body.data).toHaveLength(1);
      expect(response.body.data[0].status).toBe('EXPIRED');
    });

    it("shows the resident their visitor's entry activity (Phase 6)", async () => {
      const { invitation, rawToken, gate, guardUser, resident } = await setupGateAndPass(prisma, {
        maxUses: null,
      });

      const guardToken = await accessTokenFor(app, guardUser.email);
      await request(app.getHttpServer())
        .post(`/api/v1/security/gates/${gate.id}/entries`)
        .set('Authorization', `Bearer ${guardToken}`)
        .send({ token: rawToken, identityCheck: 'MATCHED', idempotencyKey: randomUUID() });

      const residentToken = await accessTokenFor(app, resident.email);
      const after = await request(app.getHttpServer())
        .get(`/api/v1/me/invitations/${invitation.id}`)
        .set('Authorization', `Bearer ${residentToken}`);
      expect(after.body.accessPass.lastEntryAt).toBeTruthy();
      // Guard-facing EXIT scanning was removed from the product entirely
      // (see apps/api/src/access/access.service.ts::currentVisitors's doc
      // comment) — lastExitAt can never be set again, it stays null.
      expect(after.body.accessPass.lastExitAt).toBeNull();

      // Never leaks the guard's identity to the resident.
      const body = JSON.stringify(after.body);
      expect(body).not.toContain(guardUser.email);
    });
  });

  describe('revocation', () => {
    it('lets the owner revoke their own invitation', async () => {
      const { organization, user, unit } = await createResidentWithUnit(prisma);
      const { invitation } = await createInvitation(prisma, organization.id, unit.id, user.id);
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .post(`/api/v1/me/invitations/${invitation.id}/revoke`)
        .set('Authorization', `Bearer ${token}`)
        .send({ reason: 'Plans changed' });

      expect(response.status).toBe(201);
      expect(response.body.status).toBe('REVOKED');

      const row = await prisma.invitation.findUniqueOrThrow({ where: { id: invitation.id } });
      expect(row.status).toBe('REVOKED');
      expect(row.revokedByUserId).toBe(user.id);
      expect(row.revocationReason).toBe('Plans changed');
    });

    it("rejects revocation by a resident who doesn't own the invitation", async () => {
      const { organization, user, unit } = await createResidentWithUnit(prisma);
      const { user: otherResident } = await createUserWithMembership(
        prisma,
        'RESIDENT',
        organization.id,
      );
      const { invitation } = await createInvitation(prisma, organization.id, unit.id, user.id);
      const otherToken = await accessTokenFor(app, otherResident.email);

      const response = await request(app.getHttpServer())
        .post(`/api/v1/me/invitations/${invitation.id}/revoke`)
        .set('Authorization', `Bearer ${otherToken}`)
        .send({});

      expect(response.status).toBe(404);
    });

    it('makes token resolution fail immediately after revocation', async () => {
      const { organization, user, unit } = await createResidentWithUnit(prisma);
      const { invitation, rawToken } = await createInvitation(
        prisma,
        organization.id,
        unit.id,
        user.id,
      );
      const token = await accessTokenFor(app, user.email);

      await request(app.getHttpServer())
        .post(`/api/v1/me/invitations/${invitation.id}/revoke`)
        .set('Authorization', `Bearer ${token}`)
        .send({});

      const resolveResponse = await request(app.getHttpServer()).get(
        `/api/v1/invitations/resolve/${rawToken}`,
      );
      expect(resolveResponse.body.state).toBe('REVOKED');
    });

    it('records an audit event on revocation', async () => {
      const { organization, user, unit } = await createResidentWithUnit(prisma);
      const { invitation } = await createInvitation(prisma, organization.id, unit.id, user.id);
      const token = await accessTokenFor(app, user.email);

      await request(app.getHttpServer())
        .post(`/api/v1/me/invitations/${invitation.id}/revoke`)
        .set('Authorization', `Bearer ${token}`)
        .send({});

      const events = await prisma.auditEvent.findMany({
        where: { action: 'INVITATION_REVOKED', targetId: invitation.id },
      });
      expect(events).toHaveLength(1);
      expect(events[0]?.metadata).not.toHaveProperty('registrationTokenHash');
    });

    it('is idempotent: revoking an already-revoked invitation succeeds without a second audit event', async () => {
      const { organization, user, unit } = await createResidentWithUnit(prisma);
      const { invitation } = await createInvitation(prisma, organization.id, unit.id, user.id);
      const token = await accessTokenFor(app, user.email);

      const first = await request(app.getHttpServer())
        .post(`/api/v1/me/invitations/${invitation.id}/revoke`)
        .set('Authorization', `Bearer ${token}`)
        .send({});
      expect(first.status).toBe(201);

      const second = await request(app.getHttpServer())
        .post(`/api/v1/me/invitations/${invitation.id}/revoke`)
        .set('Authorization', `Bearer ${token}`)
        .send({});
      expect(second.status).toBe(201);
      expect(second.body.status).toBe('REVOKED');

      const events = await prisma.auditEvent.findMany({
        where: { action: 'INVITATION_REVOKED', targetId: invitation.id },
      });
      expect(events).toHaveLength(1);
    });
  });

  describe('time handling', () => {
    it('reports NOT_ACTIVE_YET before validFrom', async () => {
      const { organization, user, unit } = await createResidentWithUnit(prisma);
      const { invitation } = await createInvitation(prisma, organization.id, unit.id, user.id, {
        validFrom: new Date(Date.now() + 60 * 60_000),
        validUntil: new Date(Date.now() + 2 * 60 * 60_000),
      });
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .get(`/api/v1/me/invitations/${invitation.id}`)
        .set('Authorization', `Bearer ${token}`);

      expect(response.body.status).toBe('NOT_ACTIVE_YET');
    });

    it('reports EXPIRED after validUntil without any background job', async () => {
      const { organization, user, unit } = await createResidentWithUnit(prisma);
      const { invitation } = await createInvitation(prisma, organization.id, unit.id, user.id, {
        validFrom: new Date(Date.now() - 2 * 60 * 60_000),
        validUntil: new Date(Date.now() - 60 * 60_000),
      });
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .get(`/api/v1/me/invitations/${invitation.id}`)
        .set('Authorization', `Bearer ${token}`);

      expect(response.body.status).toBe('EXPIRED');

      const row = await prisma.invitation.findUniqueOrThrow({ where: { id: invitation.id } });
      expect(row.status).toBe('PENDING_REGISTRATION'); // never persisted as EXPIRED
    });

    it('persists validFrom/validUntil as the exact UTC instant sent', async () => {
      const { user, unit } = await createResidentWithUnit(prisma);
      const token = await accessTokenFor(app, user.email);
      const validFrom = iso(1);
      const validUntil = iso(2);

      const response = await request(app.getHttpServer())
        .post('/api/v1/me/invitations')
        .set('Authorization', `Bearer ${token}`)
        .send({
          unitId: unit.id,
          visitorName: 'Visitor',
          type: 'SINGLE_USE',
          validFrom,
          validUntil,
        });

      const row = await prisma.invitation.findUniqueOrThrow({
        where: { id: response.body.invitation.id },
      });
      expect(row.validFrom.toISOString()).toBe(validFrom);
      expect(row.validUntil.toISOString()).toBe(validUntil);
    });

    it("defaults a new organization's timezone to America/Managua", async () => {
      const organization = await createOrganization(prisma);
      expect(organization.timezone).toBe('America/Managua');
    });
  });
});
