import 'reflect-metadata';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { createTestApp } from './utils/test-app.js';
import { resetDatabase } from './utils/reset-database.js';
import {
  createGuardWithGate,
  createInvitation,
  createOrganization,
  createResidentUnitMembership,
  createResidentWithUnit,
  createUnit,
  createUserWithMembership,
} from './utils/fixtures.js';
import { accessTokenFor } from './utils/auth.js';

describe('Organization settings (e2e)', () => {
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

  describe('community setup checklist (dashboard.setup)', () => {
    it('derives each step from live configuration, scoped to the admin’s community', async () => {
      const { user: admin, organization } = await createUserWithMembership(
        prisma,
        'ORGANIZATION_ADMIN',
      );
      const token = await accessTokenFor(app, admin.email);
      const setup = async () =>
        (
          await request(app.getHttpServer())
            .get(`/api/v1/organizations/${organization.id}/dashboard`)
            .set('Authorization', `Bearer ${token}`)
        ).body.setup;

      expect(await setup()).toEqual({
        contactConfigured: false,
        activeGates: 0,
        activeUnits: 0,
        residentsLinked: 0,
        residentsActivated: 0,
        guardsAssigned: 0,
        invitationsCreated: 0,
      });

      await prisma.organization.update({
        where: { id: organization.id },
        data: { contactEmail: 'admin@community.test' },
      });
      const { gate } = await createGuardWithGate(prisma, organization.id);
      const unit = await createUnit(prisma, organization.id);
      const { user: resident } = await createUserWithMembership(
        prisma,
        'RESIDENT',
        organization.id,
      );
      await createResidentUnitMembership(prisma, organization.id, unit.id, resident.id);
      // A provisioned resident who has not activated yet counts as linked only.
      const { user: pending } = await createUserWithMembership(prisma, 'RESIDENT', organization.id);
      await prisma.user.update({ where: { id: pending.id }, data: { passwordHash: null } });
      await createResidentUnitMembership(prisma, organization.id, unit.id, pending.id);
      // Other communities never count.
      await createResidentWithUnit(prisma);
      await createGuardWithGate(prisma);

      expect(await setup()).toEqual({
        contactConfigured: true,
        activeGates: 1,
        activeUnits: 1,
        residentsLinked: 2,
        residentsActivated: 1,
        guardsAssigned: 1,
        invitationsCreated: 0,
      });

      await createInvitation(prisma, organization.id, unit.id, resident.id);
      await prisma.gate.update({ where: { id: gate.id }, data: { status: 'INACTIVE' } });
      expect(await setup()).toMatchObject({
        activeGates: 0,
        guardsAssigned: 0,
        invitationsCreated: 1,
      });
    });
  });

  describe('general settings', () => {
    it('lets an organization admin update their own organization', async () => {
      const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .patch(`/api/v1/organizations/${organization.id}/settings`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'Residencial Las Flores',
          contactEmail: 'administracion@lasflores.example',
          contactPhone: '+505 8888 1234',
        });

      expect(response.status).toBe(200);
      expect(response.body.name).toBe('Residencial Las Flores');
      expect(response.body.contactEmail).toBe('administracion@lasflores.example');
      expect(response.body.contactPhone).toBe('+505 8888 1234');
    });

    it('rejects an admin updating a different organization (tenant isolation)', async () => {
      const { user } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
      const otherOrg = await createOrganization(prisma);
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .patch(`/api/v1/organizations/${otherOrg.id}/settings`)
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Hijacked Name' });

      expect(response.status).toBe(403);

      const untouched = await prisma.organization.findUniqueOrThrow({
        where: { id: otherOrg.id },
      });
      expect(untouched.name).not.toBe('Hijacked Name');
    });

    it('rejects a resident updating organization settings', async () => {
      const { organization, user } = await createResidentWithUnit(prisma);
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .patch(`/api/v1/organizations/${organization.id}/settings`)
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Should Not Work' });

      expect(response.status).toBe(403);
    });

    it('rejects a guard updating organization settings', async () => {
      const { user, organization } = await createUserWithMembership(prisma, 'SECURITY_GUARD');
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .patch(`/api/v1/organizations/${organization.id}/settings`)
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Should Not Work' });

      expect(response.status).toBe(403);
    });

    it('validates timezone against real IANA identifiers', async () => {
      const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
      const token = await accessTokenFor(app, user.email);

      const invalid = await request(app.getHttpServer())
        .patch(`/api/v1/organizations/${organization.id}/settings`)
        .set('Authorization', `Bearer ${token}`)
        .send({ timezone: 'Not/A_Real_Zone' });
      expect(invalid.status).toBe(400);

      const valid = await request(app.getHttpServer())
        .patch(`/api/v1/organizations/${organization.id}/settings`)
        .set('Authorization', `Bearer ${token}`)
        .send({ timezone: 'America/Mexico_City' });
      expect(valid.status).toBe(200);
      expect(valid.body.timezone).toBe('America/Mexico_City');
    });

    it('changing timezone only affects future interpretation, never rewrites already-stored UTC instants', async () => {
      const { organization, unit, user } = await createResidentWithUnit(prisma);
      const admin = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN', organization.id);
      const { invitation } = await createInvitation(prisma, organization.id, unit.id, user.id);
      const originalValidFrom = invitation.validFrom.toISOString();
      const originalValidUntil = invitation.validUntil.toISOString();
      const token = await accessTokenFor(app, admin.user.email);

      const response = await request(app.getHttpServer())
        .patch(`/api/v1/organizations/${organization.id}/settings`)
        .set('Authorization', `Bearer ${token}`)
        .send({ timezone: 'America/Bogota' });
      expect(response.status).toBe(200);

      const reloaded = await prisma.invitation.findUniqueOrThrow({
        where: { id: invitation.id },
      });
      expect(reloaded.validFrom.toISOString()).toBe(originalValidFrom);
      expect(reloaded.validUntil.toISOString()).toBe(originalValidUntil);
    });

    it('rejects updating the organization id or an unknown field via extra keys being ignored', async () => {
      const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .patch(`/api/v1/organizations/${organization.id}/settings`)
        .set('Authorization', `Bearer ${token}`)
        .send({ id: 'hijacked-id', name: 'Legit Name Change' });

      expect(response.status).toBe(200);
      expect(response.body.id).toBe(organization.id);
      expect(response.body.name).toBe('Legit Name Change');
    });
  });

  describe('policy', () => {
    it('returns the documented defaults when no policy row exists yet', async () => {
      const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .get(`/api/v1/organizations/${organization.id}/policy`)
        .set('Authorization', `Bearer ${token}`);

      expect(response.status).toBe(200);
      expect(response.body.maxInvitationDurationHours).toBe(24);
      expect(response.body.requireGateIdentityCheck).toBe(true);
    });

    it('lets an admin update policy fields within their bounds', async () => {
      const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .patch(`/api/v1/organizations/${organization.id}/policy`)
        .set('Authorization', `Bearer ${token}`)
        .send({ maxInvitationDurationHours: 48, allowDayPass: false });

      expect(response.status).toBe(200);
      expect(response.body.maxInvitationDurationHours).toBe(48);
      expect(response.body.allowDayPass).toBe(false);
      // Untouched fields keep their defaults.
      expect(response.body.requireGateIdentityCheck).toBe(true);
    });

    it('rejects out-of-range policy values', async () => {
      const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .patch(`/api/v1/organizations/${organization.id}/policy`)
        .set('Authorization', `Bearer ${token}`)
        .send({ maxInvitationDurationHours: 999_999 });

      expect(response.status).toBe(400);
    });

    it('rejects a resident updating policy', async () => {
      const { organization, user } = await createResidentWithUnit(prisma);
      const token = await accessTokenFor(app, user.email);

      const response = await request(app.getHttpServer())
        .patch(`/api/v1/organizations/${organization.id}/policy`)
        .set('Authorization', `Bearer ${token}`)
        .send({ allowDayPass: false });

      expect(response.status).toBe(403);
    });

    it('does not retroactively invalidate an already-issued DAY_PASS when allowDayPass is later disabled', async () => {
      const { organization, unit, user } = await createResidentWithUnit(prisma);
      const admin = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN', organization.id);
      const { invitation } = await createInvitation(prisma, organization.id, unit.id, user.id, {
        type: 'DAY_PASS',
        status: 'REGISTERED',
      });
      const token = await accessTokenFor(app, admin.user.email);

      const policyUpdate = await request(app.getHttpServer())
        .patch(`/api/v1/organizations/${organization.id}/policy`)
        .set('Authorization', `Bearer ${token}`)
        .send({ allowDayPass: false });
      expect(policyUpdate.status).toBe(200);

      const reloadedInvitation = await prisma.invitation.findUniqueOrThrow({
        where: { id: invitation.id },
      });
      expect(reloadedInvitation.type).toBe('DAY_PASS');
      expect(reloadedInvitation.status).toBe('REGISTERED');
    });

    it('audits both settings and policy changes with changed-field metadata', async () => {
      const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
      const token = await accessTokenFor(app, user.email);

      await request(app.getHttpServer())
        .patch(`/api/v1/organizations/${organization.id}/settings`)
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Audited Name' });

      await request(app.getHttpServer())
        .patch(`/api/v1/organizations/${organization.id}/policy`)
        .set('Authorization', `Bearer ${token}`)
        .send({ allowDayPass: false });

      const settingsAudit = await prisma.auditEvent.findFirst({
        where: { organizationId: organization.id, action: 'ORGANIZATION_SETTINGS_UPDATED' },
      });
      expect(settingsAudit).not.toBeNull();
      expect((settingsAudit?.metadata as Record<string, unknown>).name).toMatchObject({
        after: 'Audited Name',
      });

      const policyAudit = await prisma.auditEvent.findFirst({
        where: { organizationId: organization.id, action: 'ORGANIZATION_POLICY_UPDATED' },
      });
      expect(policyAudit).not.toBeNull();
      expect((policyAudit?.metadata as Record<string, unknown>).allowDayPass).toMatchObject({
        before: true,
        after: false,
      });
    });
  });
});
