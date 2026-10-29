import 'reflect-metadata';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { VISITOR_PRIVACY_NOTICE_VERSION } from '@acceso/validation';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { createTestApp } from './utils/test-app.js';
import { resetDatabase } from './utils/reset-database.js';
import { resetRateLimits } from './utils/reset-rate-limits.js';
import {
  createInvitation,
  createRecurrenceRule,
  createResidentWithUnit,
} from './utils/fixtures.js';

function minutesFromNow(minutes: number): Date {
  return new Date(Date.now() + minutes * 60 * 1000);
}

describe('Visitor Registration (e2e)', () => {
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

  async function setupInvitation(overrides: Parameters<typeof createInvitation>[4] = {}) {
    const { organization, unit, user } = await createResidentWithUnit(prisma);
    const { invitation, rawToken } = await createInvitation(
      prisma,
      organization.id,
      unit.id,
      user.id,
      overrides,
    );
    return { organization, unit, invitation, rawToken };
  }

  describe('registration', () => {
    it('lets a visitor register from a valid invitation', async () => {
      const { rawToken, invitation } = await setupInvitation();

      const response = await request(app.getHttpServer())
        .post(`/api/v1/invitations/${rawToken}/register`)
        .send({
          fullName: 'Maria Visitante',
          documentType: 'CEDULA',
          documentNumber: '001-010190-0001A',
          consentAccepted: true,
        });

      expect(response.status).toBe(201);
      expect(response.body.visitorName).toBe('Maria Visitante');
      expect(response.body.passUrl).toMatch(/\/p\//);
      expect(response.body.status).toBeDefined();

      const updated = await prisma.invitation.findUniqueOrThrow({ where: { id: invitation.id } });
      expect(updated.status).toBe('REGISTERED');
      expect(updated.registeredAt).not.toBeNull();
    });

    it('copies a fresh RecurrenceRule row onto the AccessPass for a RECURRING invitation', async () => {
      const { organization, unit, user } = await createResidentWithUnit(prisma);
      const recurrenceRule = await createRecurrenceRule(prisma, organization.id, {
        daysOfWeek: [1, 3, 5],
        startTime: '07:00',
        endTime: '16:00',
        maxVisits: 12,
      });
      const { rawToken } = await createInvitation(prisma, organization.id, unit.id, user.id, {
        type: 'RECURRING',
        maxUses: null,
        recurrenceRuleId: recurrenceRule.id,
      });

      const response = await request(app.getHttpServer())
        .post(`/api/v1/invitations/${rawToken}/register`)
        .send({
          fullName: 'Maria Visitante',
          documentType: 'CEDULA',
          documentNumber: '001-010190-0001A',
          consentAccepted: true,
        });

      expect(response.status).toBe(201);

      const passWithRule = await prisma.accessPass.findFirstOrThrow({
        where: { visitor: { fullName: 'Maria Visitante' } },
        include: { recurrenceRule: true },
      });
      expect(passWithRule.recurrenceRule).not.toBeNull();
      // A fresh, independently-owned row — never the same id as the
      // invitation's RecurrenceRule — per the "copy, don't share"
      // precedent this follows (see visitor-registration.service.ts).
      expect(passWithRule.recurrenceRule?.id).not.toBe(recurrenceRule.id);
      expect(passWithRule.recurrenceRule?.daysOfWeek).toEqual([1, 3, 5]);
      expect(passWithRule.recurrenceRule?.startTime).toBe('07:00');
      expect(passWithRule.recurrenceRule?.endTime).toBe('16:00');
      // maxVisits becomes the pass's own maxUses cap — the same
      // useCount/maxUses mechanism DAY_PASS/SINGLE_USE already use.
      expect(passWithRule.maxUses).toBe(12);
    });

    it('rejects an expired invitation', async () => {
      const { rawToken } = await setupInvitation({
        validFrom: minutesFromNow(-120),
        validUntil: minutesFromNow(-60),
        registrationTokenExpiresAt: minutesFromNow(-60),
      });

      const response = await request(app.getHttpServer())
        .post(`/api/v1/invitations/${rawToken}/register`)
        .send({ fullName: 'Visitor', consentAccepted: true });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('INVITATION_REGISTRATION_INVALID');
    });

    it('rejects a revoked invitation', async () => {
      const { rawToken } = await setupInvitation({
        status: 'REVOKED',
        revokedAt: new Date(),
      });

      const response = await request(app.getHttpServer())
        .post(`/api/v1/invitations/${rawToken}/register`)
        .send({ fullName: 'Visitor', consentAccepted: true });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('INVITATION_REGISTRATION_INVALID');
    });

    it('rejects an invalid/unknown token', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/invitations/totally-made-up-token/register')
        .send({ fullName: 'Visitor', consentAccepted: true });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('INVITATION_REGISTRATION_INVALID');
    });

    it('rejects registering an already-registered invitation', async () => {
      const { rawToken } = await setupInvitation({ status: 'REGISTERED' });

      const response = await request(app.getHttpServer())
        .post(`/api/v1/invitations/${rawToken}/register`)
        .send({ fullName: 'Visitor', consentAccepted: true });

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe('CONFLICT');
    });

    it('rejects a malformed request (missing consent)', async () => {
      const { rawToken } = await setupInvitation();

      const response = await request(app.getHttpServer())
        .post(`/api/v1/invitations/${rawToken}/register`)
        .send({ fullName: 'Visitor' });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('enforces a policy-required document (default policy requires one)', async () => {
      const { rawToken } = await setupInvitation();

      const response = await request(app.getHttpServer())
        .post(`/api/v1/invitations/${rawToken}/register`)
        .send({ fullName: 'Visitor', consentAccepted: true });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VISITOR_REGISTRATION_POLICY_VIOLATION');
    });

    it('leaves optional fields optional when policy allows', async () => {
      const { organization, rawToken } = await setupInvitation();
      await prisma.organizationPolicy.create({
        data: {
          organizationId: organization.id,
          requireVisitorDocument: false,
          requireVisitorDateOfBirth: false,
          requireVisitorPhone: false,
        },
      });

      const response = await request(app.getHttpServer())
        .post(`/api/v1/invitations/${rawToken}/register`)
        .send({ fullName: 'Minimal Visitor', consentAccepted: true });

      expect(response.status).toBe(201);
    });

    it('enforces the vehicle-plate policy rule', async () => {
      const { organization, rawToken } = await setupInvitation();
      await prisma.organizationPolicy.create({
        data: {
          organizationId: organization.id,
          requireVisitorDocument: false,
          allowResidentVehiclePlate: false,
        },
      });

      const response = await request(app.getHttpServer())
        .post(`/api/v1/invitations/${rawToken}/register`)
        .send({ fullName: 'Visitor', vehiclePlate: 'M-1234', consentAccepted: true });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VISITOR_REGISTRATION_POLICY_VIOLATION');
    });

    it('allows registering before validFrom (in-advance registration is the normal flow)', async () => {
      const { rawToken } = await setupInvitation({
        validFrom: minutesFromNow(120),
        validUntil: minutesFromNow(180),
        registrationTokenExpiresAt: minutesFromNow(180),
      });

      const response = await request(app.getHttpServer())
        .post(`/api/v1/invitations/${rawToken}/register`)
        .send({
          fullName: 'Early Bird',
          documentType: 'CEDULA',
          documentNumber: '111-111111-1111A',
          consentAccepted: true,
        });

      expect(response.status).toBe(201);
      expect(response.body.status).toBe('NOT_ACTIVE_YET');
    });
  });

  describe('security', () => {
    it('never persists the raw access-pass token', async () => {
      const { rawToken } = await setupInvitation();

      const response = await request(app.getHttpServer())
        .post(`/api/v1/invitations/${rawToken}/register`)
        .send({
          fullName: 'Visitor',
          documentType: 'CEDULA',
          documentNumber: '001-010190-0001A',
          consentAccepted: true,
        });

      const rawPassToken = (response.body.passUrl as string).split('/p/')[1] ?? '';
      expect(rawPassToken.length).toBeGreaterThanOrEqual(32);

      const pass = await prisma.accessPass.findFirstOrThrow();
      expect(pass.tokenHash).not.toBe(rawPassToken);
      expect(pass.tokenHash).toHaveLength(64);
    });

    it('ignores organizationId/unitId supplied in the request body', async () => {
      const { rawToken, organization, unit } = await setupInvitation();
      const otherOrg = await prisma.organization.create({ data: { name: 'Attacker Org' } });
      const otherUnit = await prisma.unit.create({
        data: { organizationId: otherOrg.id, code: 'x', displayName: 'Attacker Unit' },
      });

      await request(app.getHttpServer())
        .post(`/api/v1/invitations/${rawToken}/register`)
        .send({
          fullName: 'Visitor',
          documentType: 'CEDULA',
          documentNumber: '001-010190-0001A',
          consentAccepted: true,
          organizationId: otherOrg.id,
          unitId: otherUnit.id,
        })
        .expect(201);

      const pass = await prisma.accessPass.findFirstOrThrow();
      expect(pass.organizationId).toBe(organization.id);
      expect(pass.unitId).toBe(unit.id);
    });

    it('rate-limits the registration endpoint per IP + route scope', async () => {
      const { rawToken } = await setupInvitation();

      // The endpoint's own limit is 10/5min; the 11th request in the
      // window should be rejected regardless of the invitation's own
      // already-registered state (rate limiting runs before validation).
      for (let i = 0; i < 10; i += 1) {
        await request(app.getHttpServer())
          .post(`/api/v1/invitations/${rawToken}/register`)
          .send({ fullName: 'Visitor', consentAccepted: true });
      }

      const response = await request(app.getHttpServer())
        .post(`/api/v1/invitations/${rawToken}/register`)
        .send({ fullName: 'Visitor', consentAccepted: true });

      expect(response.status).toBe(429);
      expect(response.body.error.code).toBe('AUTH_RATE_LIMITED');
    });
  });

  describe('identity reuse', () => {
    it('reuses an existing Visitor within the same org when the document matches', async () => {
      const { organization, unit, user } = await createResidentWithUnit(prisma);
      const { rawToken: tokenA } = await createInvitation(
        prisma,
        organization.id,
        unit.id,
        user.id,
      );
      const { rawToken: tokenB } = await createInvitation(
        prisma,
        organization.id,
        unit.id,
        user.id,
      );

      await request(app.getHttpServer())
        .post(`/api/v1/invitations/${tokenA}/register`)
        .send({
          fullName: 'Repeat Visitor',
          documentType: 'CEDULA',
          documentNumber: '001-010190-0001A',
          consentAccepted: true,
        })
        .expect(201);
      await request(app.getHttpServer())
        .post(`/api/v1/invitations/${tokenB}/register`)
        .send({
          fullName: 'Repeat Visitor',
          documentType: 'CEDULA',
          documentNumber: '001-010190-0001A',
          consentAccepted: true,
        })
        .expect(201);

      const passes = await prisma.accessPass.findMany({ orderBy: { createdAt: 'asc' } });
      expect(passes).toHaveLength(2);
      expect(passes[0]?.visitorId).toBe(passes[1]?.visitorId);
      expect(await prisma.visitor.count()).toBe(1);
    });

    it("refreshes the reused visitor's self-reported name on each registration, not just the first", async () => {
      const { organization, unit, user } = await createResidentWithUnit(prisma);
      const { rawToken: tokenA } = await createInvitation(
        prisma,
        organization.id,
        unit.id,
        user.id,
      );
      const { rawToken: tokenB } = await createInvitation(
        prisma,
        organization.id,
        unit.id,
        user.id,
      );

      await request(app.getHttpServer())
        .post(`/api/v1/invitations/${tokenA}/register`)
        .send({
          fullName: 'First Time Name',
          documentType: 'CEDULA',
          documentNumber: '001-010190-0002B',
          consentAccepted: true,
        })
        .expect(201);
      await request(app.getHttpServer())
        .post(`/api/v1/invitations/${tokenB}/register`)
        .send({
          fullName: 'Updated Name',
          documentType: 'CEDULA',
          documentNumber: '001-010190-0002B',
          consentAccepted: true,
        })
        .expect(201);

      expect(await prisma.visitor.count()).toBe(1);
      const visitor = await prisma.visitor.findFirstOrThrow({});
      expect(visitor.fullName).toBe('Updated Name');
    });

    it('does not reuse or leak a visitor across organizations, even with the same document', async () => {
      const { organization: orgA, unit: unitA, user: userA } = await createResidentWithUnit(prisma);
      const { organization: orgB, unit: unitB, user: userB } = await createResidentWithUnit(prisma);
      const { rawToken: tokenA } = await createInvitation(prisma, orgA.id, unitA.id, userA.id);
      const { rawToken: tokenB } = await createInvitation(prisma, orgB.id, unitB.id, userB.id);

      await request(app.getHttpServer())
        .post(`/api/v1/invitations/${tokenA}/register`)
        .send({
          fullName: 'Cross Org Visitor',
          documentType: 'CEDULA',
          documentNumber: '001-010190-0001A',
          consentAccepted: true,
        })
        .expect(201);
      await request(app.getHttpServer())
        .post(`/api/v1/invitations/${tokenB}/register`)
        .send({
          fullName: 'Cross Org Visitor',
          documentType: 'CEDULA',
          documentNumber: '001-010190-0001A',
          consentAccepted: true,
        })
        .expect(201);

      expect(await prisma.visitor.count()).toBe(2);
      const identities = await prisma.visitorIdentity.findMany();
      expect(identities).toHaveLength(2);
      expect(identities[0]?.documentLookupHash).not.toBe(identities[1]?.documentLookupHash);
    });

    it('does not merge visitors by name alone', async () => {
      const { organization, unit, user } = await createResidentWithUnit(prisma);
      const { rawToken: tokenA } = await createInvitation(
        prisma,
        organization.id,
        unit.id,
        user.id,
      );
      const { rawToken: tokenB } = await createInvitation(
        prisma,
        organization.id,
        unit.id,
        user.id,
      );
      await prisma.organizationPolicy.create({
        data: { organizationId: organization.id, requireVisitorDocument: false },
      });

      await request(app.getHttpServer())
        .post(`/api/v1/invitations/${tokenA}/register`)
        .send({ fullName: 'Juan Perez', consentAccepted: true })
        .expect(201);
      await request(app.getHttpServer())
        .post(`/api/v1/invitations/${tokenB}/register`)
        .send({ fullName: 'Juan Perez', consentAccepted: true })
        .expect(201);

      expect(await prisma.visitor.count()).toBe(2);
    });

    it('normalizes document numbers for matching (dashes/case-insensitive)', async () => {
      const { organization, unit, user } = await createResidentWithUnit(prisma);
      const { rawToken: tokenA } = await createInvitation(
        prisma,
        organization.id,
        unit.id,
        user.id,
      );
      const { rawToken: tokenB } = await createInvitation(
        prisma,
        organization.id,
        unit.id,
        user.id,
      );

      await request(app.getHttpServer())
        .post(`/api/v1/invitations/${tokenA}/register`)
        .send({
          fullName: 'Visitor',
          documentType: 'CEDULA',
          documentNumber: '001-010190-0001A',
          consentAccepted: true,
        })
        .expect(201);
      await request(app.getHttpServer())
        .post(`/api/v1/invitations/${tokenB}/register`)
        .send({
          fullName: 'Visitor',
          documentType: 'CEDULA',
          documentNumber: '0010101900001a',
          consentAccepted: true,
        })
        .expect(201);

      expect(await prisma.visitor.count()).toBe(1);
    });
  });

  describe('concurrency', () => {
    it('two concurrent registrations against the same invitation produce exactly one AccessPass', async () => {
      const { rawToken, invitation } = await setupInvitation();
      const body = {
        fullName: 'Racer',
        documentType: 'CEDULA' as const,
        documentNumber: '999-999999-9999A',
        consentAccepted: true,
      };

      const [first, second] = await Promise.all([
        request(app.getHttpServer()).post(`/api/v1/invitations/${rawToken}/register`).send(body),
        request(app.getHttpServer()).post(`/api/v1/invitations/${rawToken}/register`).send(body),
      ]);

      const statuses = [first.status, second.status].sort();
      expect(statuses).toEqual([201, 409]);

      const passes = await prisma.accessPass.findMany({ where: { invitationId: invitation.id } });
      expect(passes).toHaveLength(1);

      const updated = await prisma.invitation.findUniqueOrThrow({ where: { id: invitation.id } });
      expect(updated.status).toBe('REGISTERED');

      const registeredEvents = await prisma.auditEvent.count({
        where: { action: 'VISITOR_REGISTERED' },
      });
      const createdEvents = await prisma.auditEvent.count({
        where: { action: 'ACCESS_PASS_CREATED' },
      });
      const consentEvents = await prisma.auditEvent.count({
        where: { action: 'CONSENT_ACCEPTED' },
      });
      expect(registeredEvents).toBe(1);
      expect(createdEvents).toBe(1);
      expect(consentEvents).toBe(1);
    });
  });

  describe('access pass', () => {
    it('gives SINGLE_USE invitations a pass with maxUses = 1', async () => {
      const { rawToken } = await setupInvitation({ type: 'SINGLE_USE' });

      await request(app.getHttpServer())
        .post(`/api/v1/invitations/${rawToken}/register`)
        .send({
          fullName: 'Visitor',
          documentType: 'CEDULA',
          documentNumber: '001-010190-0001A',
          consentAccepted: true,
        })
        .expect(201);

      const pass = await prisma.accessPass.findFirstOrThrow();
      expect(pass.maxUses).toBe(1);
    });

    it('copies validFrom/validUntil from the invitation exactly', async () => {
      const validFrom = minutesFromNow(30);
      const validUntil = minutesFromNow(90);
      const { rawToken } = await setupInvitation({
        validFrom,
        validUntil,
        registrationTokenExpiresAt: validUntil,
      });

      await request(app.getHttpServer())
        .post(`/api/v1/invitations/${rawToken}/register`)
        .send({
          fullName: 'Visitor',
          documentType: 'CEDULA',
          documentNumber: '001-010190-0001A',
          consentAccepted: true,
        })
        .expect(201);

      const pass = await prisma.accessPass.findFirstOrThrow();
      expect(pass.validFrom.toISOString()).toBe(validFrom.toISOString());
      expect(pass.validUntil.toISOString()).toBe(validUntil.toISOString());
    });
  });

  describe('consent', () => {
    it('creates a ConsentRecord with a policy version on registration', async () => {
      const { rawToken } = await setupInvitation();

      await request(app.getHttpServer())
        .post(`/api/v1/invitations/${rawToken}/register`)
        .send({
          fullName: 'Visitor',
          documentType: 'CEDULA',
          documentNumber: '001-010190-0001A',
          consentAccepted: true,
        })
        .expect(201);

      const consent = await prisma.consentRecord.findFirstOrThrow();
      expect(consent.consentType).toBe('DATA_PROCESSING');
      expect(consent.policyVersion).toBe(VISITOR_PRIVACY_NOTICE_VERSION);
    });

    it('does not duplicate consent on a losing concurrent registration', async () => {
      const { rawToken } = await setupInvitation();
      const body = {
        fullName: 'Racer',
        documentType: 'CEDULA' as const,
        documentNumber: '888-888888-8888A',
        consentAccepted: true,
      };

      await Promise.all([
        request(app.getHttpServer()).post(`/api/v1/invitations/${rawToken}/register`).send(body),
        request(app.getHttpServer()).post(`/api/v1/invitations/${rawToken}/register`).send(body),
      ]);

      expect(await prisma.consentRecord.count()).toBe(1);
    });
  });
});
