import 'reflect-metadata';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { createTestApp } from './utils/test-app.js';
import { resetDatabase } from './utils/reset-database.js';
import {
  createInvitation,
  createOrganization,
  createResidentWithUnit,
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
