import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { createTestApp } from './utils/test-app.js';
import { resetDatabase } from './utils/reset-database.js';
import { resetRateLimits } from './utils/reset-rate-limits.js';
import {
  createGate,
  createGuardWithGate,
  createOrganization,
  createResidentWithUnit,
  createUserWithMembership,
  createVisitor,
  setupGateAndPass,
} from './utils/fixtures.js';
import { accessTokenFor } from './utils/auth.js';

function minutesFromNow(minutes: number): Date {
  return new Date(Date.now() + minutes * 60 * 1000);
}

describe('Security scanner (e2e)', () => {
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

  async function scan(token: string, gateId: string, passToken: string) {
    return request(app.getHttpServer())
      .post(`/api/v1/security/gates/${gateId}/scan`)
      .set('Authorization', `Bearer ${token}`)
      .send({ token: passToken });
  }

  async function confirmEntry(
    token: string,
    gateId: string,
    passToken: string,
    identityCheck: 'MATCHED' | 'MISMATCH' | 'NOT_PRESENTED' | undefined,
    idempotencyKey: string,
  ) {
    return request(app.getHttpServer())
      .post(`/api/v1/security/gates/${gateId}/entries`)
      .set('Authorization', `Bearer ${token}`)
      .send({ token: passToken, identityCheck, idempotencyKey });
  }

  async function confirmExit(
    token: string,
    gateId: string,
    passToken: string,
    idempotencyKey: string,
  ) {
    return request(app.getHttpServer())
      .post(`/api/v1/security/gates/${gateId}/exits`)
      .set('Authorization', `Bearer ${token}`)
      .send({ token: passToken, idempotencyKey });
  }

  async function rejectEntry(
    token: string,
    gateId: string,
    passToken: string,
    idempotencyKey: string,
  ) {
    return request(app.getHttpServer())
      .post(`/api/v1/security/gates/${gateId}/entries`)
      .set('Authorization', `Bearer ${token}`)
      .send({ token: passToken, reject: true, idempotencyKey });
  }

  describe('scan', () => {
    it('AUTHORIZED for a valid pass, with identity check required by default', async () => {
      const { rawToken, gate, guardUser } = await setupGateAndPass(prisma);
      const guardToken = await accessTokenFor(app, guardUser.email);

      const response = await scan(guardToken, gate.id, rawToken);

      expect(response.status).toBe(201);
      expect(response.body.decision).toBe('AUTHORIZED');
      expect(response.body.identityCheckRequired).toBe(true);
      expect(response.body.visitor.name).toBeTruthy();
      expect(response.body.visitor.document).toBeNull();
      expect(response.body.pass.remainingUses).toBe(1);
    });

    it('does not increment useCount, even across repeated scans', async () => {
      const { rawToken, gate, guardUser, accessPass } = await setupGateAndPass(prisma);
      const guardToken = await accessTokenFor(app, guardUser.email);

      await scan(guardToken, gate.id, rawToken);
      await scan(guardToken, gate.id, rawToken);
      await scan(guardToken, gate.id, rawToken);

      const fresh = await prisma.accessPass.findUniqueOrThrow({ where: { id: accessPass.id } });
      expect(fresh.useCount).toBe(0);
      expect(fresh.status).toBe('ACTIVE');
    });

    it('DENIED/PASS_EXPIRED for an expired pass', async () => {
      const { rawToken, gate, guardUser } = await setupGateAndPass(prisma, {
        validFrom: minutesFromNow(-120),
        validUntil: minutesFromNow(-60),
      });
      const guardToken = await accessTokenFor(app, guardUser.email);

      const response = await scan(guardToken, gate.id, rawToken);
      expect(response.body.decision).toBe('DENIED');
      expect(response.body.reason).toBe('PASS_EXPIRED');
    });

    it('DENIED/PASS_REVOKED for a revoked pass', async () => {
      const { rawToken, gate, guardUser } = await setupGateAndPass(prisma, {
        status: 'REVOKED',
        revokedAt: new Date(),
      });
      const guardToken = await accessTokenFor(app, guardUser.email);

      const response = await scan(guardToken, gate.id, rawToken);
      expect(response.body.decision).toBe('DENIED');
      expect(response.body.reason).toBe('PASS_REVOKED');
    });

    it('DENIED/PASS_USED for an already-used pass', async () => {
      const { rawToken, gate, guardUser } = await setupGateAndPass(prisma, { status: 'USED' });
      const guardToken = await accessTokenFor(app, guardUser.email);

      const response = await scan(guardToken, gate.id, rawToken);
      expect(response.body.decision).toBe('DENIED');
      expect(response.body.reason).toBe('PASS_USED');
    });

    it('DENIED/VISITOR_BLOCKED for a blocked visitor', async () => {
      const { rawToken, gate, guardUser, visitor } = await setupGateAndPass(prisma);
      await prisma.visitor.update({ where: { id: visitor.id }, data: { status: 'BLOCKED' } });
      const guardToken = await accessTokenFor(app, guardUser.email);

      const response = await scan(guardToken, gate.id, rawToken);
      expect(response.body.decision).toBe('DENIED');
      expect(response.body.reason).toBe('VISITOR_BLOCKED');
    });

    it('INVALID for a random, never-issued token', async () => {
      const { gate, guardUser } = await setupGateAndPass(prisma);
      const guardToken = await accessTokenFor(app, guardUser.email);

      const response = await scan(guardToken, gate.id, 'totally-made-up-token');
      expect(response.body.decision).toBe('INVALID');
    });
  });

  describe('guard authorization', () => {
    it('an assigned guard can scan at their assigned gate', async () => {
      const { rawToken, gate, guardUser } = await setupGateAndPass(prisma);
      const guardToken = await accessTokenFor(app, guardUser.email);
      const response = await scan(guardToken, gate.id, rawToken);
      expect(response.status).toBe(201);
    });

    it('a guard cannot scan at a gate they are not assigned to', async () => {
      const { rawToken, organization, guardUser } = await setupGateAndPass(prisma);
      const otherGate = await createGate(prisma, organization.id);
      const guardToken = await accessTokenFor(app, guardUser.email);

      const response = await scan(guardToken, otherGate.id, rawToken);
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('FORBIDDEN_GATE');
    });

    it("a guard cannot confirm at another tenant's gate", async () => {
      const { rawToken, guardUser } = await setupGateAndPass(prisma);
      const { gate: otherOrgGate } = await createGuardWithGate(prisma);

      const guardToken = await accessTokenFor(app, guardUser.email);
      const response = await scan(guardToken, otherOrgGate.id, rawToken);
      expect(response.status).toBe(403);
    });

    it('a resident cannot call security endpoints', async () => {
      const { rawToken, gate } = await setupGateAndPass(prisma);
      const { user: otherResident } = await createResidentWithUnit(prisma);
      const token = await accessTokenFor(app, otherResident.email);

      const response = await scan(token, gate.id, rawToken);
      expect(response.status).toBe(403);
    });

    it('an org admin cannot impersonate a guard', async () => {
      const { rawToken, gate, organization } = await setupGateAndPass(prisma);
      const { user: admin } = await createUserWithMembership(
        prisma,
        'ORGANIZATION_ADMIN',
        organization.id,
      );
      const token = await accessTokenFor(app, admin.email);

      const response = await scan(token, gate.id, rawToken);
      expect(response.status).toBe(403);
    });

    it('an inactive guard membership is rejected', async () => {
      const { rawToken, gate, guardUser, guardMembership } = await setupGateAndPass(prisma);
      await prisma.organizationMembership.update({
        where: { id: guardMembership.id },
        data: { status: 'DISABLED' },
      });
      const token = await accessTokenFor(app, guardUser.email);

      const response = await scan(token, gate.id, rawToken);
      expect(response.status).toBe(403);
    });

    it('an inactive gate assignment is rejected', async () => {
      const { rawToken, gate, guardUser, guardMembership } = await setupGateAndPass(prisma);
      const assignment = await prisma.guardGateAssignment.findFirstOrThrow({
        where: { gateId: gate.id, membershipId: guardMembership.id },
      });
      await prisma.guardGateAssignment.update({
        where: { id: assignment.id },
        data: { status: 'INACTIVE' },
      });
      const token = await accessTokenFor(app, guardUser.email);

      const response = await scan(token, gate.id, rawToken);
      expect(response.status).toBe(403);
    });

    it('an inactive gate is rejected', async () => {
      const { rawToken, gate, guardUser } = await setupGateAndPass(prisma);
      await prisma.gate.update({ where: { id: gate.id }, data: { status: 'INACTIVE' } });
      const token = await accessTokenFor(app, guardUser.email);

      const response = await scan(token, gate.id, rawToken);
      expect(response.status).toBe(403);
    });
  });

  describe('identity check', () => {
    it('blocks confirmation without a MATCHED identity check when required', async () => {
      const { rawToken, gate, guardUser } = await setupGateAndPass(prisma);
      const token = await accessTokenFor(app, guardUser.email);

      const response = await confirmEntry(token, gate.id, rawToken, undefined, randomUUID());
      expect(response.status).toBe(201);
      expect(response.body.decision).toBe('DENIED');
      expect(response.body.reason).toBe('IDENTITY_NOT_PRESENTED');

      const pass = await prisma.accessPass.findFirstOrThrow({});
      expect(pass.useCount).toBe(0);
    });

    it('denies MISMATCH', async () => {
      const { rawToken, gate, guardUser } = await setupGateAndPass(prisma);
      const token = await accessTokenFor(app, guardUser.email);

      const response = await confirmEntry(token, gate.id, rawToken, 'MISMATCH', randomUUID());
      expect(response.body.decision).toBe('DENIED');
      expect(response.body.reason).toBe('IDENTITY_MISMATCH');
    });

    it('denies NOT_PRESENTED', async () => {
      const { rawToken, gate, guardUser } = await setupGateAndPass(prisma);
      const token = await accessTokenFor(app, guardUser.email);

      const response = await confirmEntry(token, gate.id, rawToken, 'NOT_PRESENTED', randomUUID());
      expect(response.body.decision).toBe('DENIED');
      expect(response.body.reason).toBe('IDENTITY_NOT_PRESENTED');
    });

    it('allows entry without an identity check when the policy does not require one', async () => {
      const { organization, rawToken, gate, guardUser } = await setupGateAndPass(prisma);
      await prisma.organizationPolicy.create({
        data: { organizationId: organization.id, requireGateIdentityCheck: false },
      });
      const token = await accessTokenFor(app, guardUser.email);

      const response = await confirmEntry(token, gate.id, rawToken, undefined, randomUUID());
      expect(response.body.decision).toBe('AUTHORIZED');
    });
  });

  describe('entry confirmation', () => {
    it('SINGLE_USE entry succeeds once, increments useCount atomically, and marks the pass USED', async () => {
      const { rawToken, gate, guardUser, accessPass } = await setupGateAndPass(prisma, {
        maxUses: 1,
      });
      const token = await accessTokenFor(app, guardUser.email);

      const response = await confirmEntry(token, gate.id, rawToken, 'MATCHED', randomUUID());
      expect(response.status).toBe(201);
      expect(response.body.decision).toBe('AUTHORIZED');
      expect(response.body.event.id).toBeTruthy();

      const pass = await prisma.accessPass.findUniqueOrThrow({ where: { id: accessPass.id } });
      expect(pass.useCount).toBe(1);
      expect(pass.status).toBe('USED');

      const events = await prisma.accessEvent.findMany({ where: { accessPassId: accessPass.id } });
      expect(events).toHaveLength(1);
      expect(events[0]?.eventType).toBe('ENTRY');

      const audit = await prisma.auditEvent.findMany({ where: { action: 'ENTRY_CONFIRMED' } });
      expect(audit).toHaveLength(1);
    });

    it('a second, independent confirmation attempt fails as PASS_USED', async () => {
      const { rawToken, gate, guardUser } = await setupGateAndPass(prisma, { maxUses: 1 });
      const token = await accessTokenFor(app, guardUser.email);

      await confirmEntry(token, gate.id, rawToken, 'MATCHED', randomUUID());
      const second = await confirmEntry(token, gate.id, rawToken, 'MATCHED', randomUUID());

      expect(second.body.decision).toBe('DENIED');
      expect(second.body.reason).toBe('PASS_USED');
    });

    it('WRONG_ORGANIZATION when the pass belongs to a different organization than the gate', async () => {
      const { rawToken } = await setupGateAndPass(prisma);
      const { gate: otherGate, user: otherGuard } = await createGuardWithGate(prisma);
      const token = await accessTokenFor(app, otherGuard.email);

      const response = await confirmEntry(token, otherGate.id, rawToken, 'MATCHED', randomUUID());
      expect(response.body.decision).toBe('WRONG_ORGANIZATION');
    });

    it('an explicit guard rejection denies entry with GUARD_DENIED, overriding an otherwise-AUTHORIZED pass', async () => {
      const { rawToken, gate, guardUser, accessPass } = await setupGateAndPass(prisma);
      const token = await accessTokenFor(app, guardUser.email);

      const response = await rejectEntry(token, gate.id, rawToken, randomUUID());
      expect(response.body.decision).toBe('DENIED');
      expect(response.body.reason).toBe('GUARD_DENIED');

      const pass = await prisma.accessPass.findUniqueOrThrow({ where: { id: accessPass.id } });
      expect(pass.useCount).toBe(0);
      expect(pass.status).toBe('ACTIVE');
    });

    it('a guard rejection does not require an identity check even when policy requires one', async () => {
      const { rawToken, gate, guardUser } = await setupGateAndPass(prisma);
      const token = await accessTokenFor(app, guardUser.email);

      // No identityCheck field sent at all — reject alone is sufficient.
      const response = await rejectEntry(token, gate.id, rawToken, randomUUID());
      expect(response.body.decision).toBe('DENIED');
      expect(response.body.reason).toBe('GUARD_DENIED');
    });
  });

  describe('idempotency', () => {
    it('a retried request with the same idempotency key returns the same success, without a second event', async () => {
      const { rawToken, gate, guardUser, accessPass } = await setupGateAndPass(prisma, {
        maxUses: 1,
      });
      const token = await accessTokenFor(app, guardUser.email);
      const key = randomUUID();

      const first = await confirmEntry(token, gate.id, rawToken, 'MATCHED', key);
      const retry = await confirmEntry(token, gate.id, rawToken, 'MATCHED', key);

      expect(first.body.decision).toBe('AUTHORIZED');
      expect(retry.body.decision).toBe('AUTHORIZED');
      expect(retry.body.event.id).toBe(first.body.event.id);

      const events = await prisma.accessEvent.findMany({ where: { accessPassId: accessPass.id } });
      expect(events).toHaveLength(1);

      const pass = await prisma.accessPass.findUniqueOrThrow({ where: { id: accessPass.id } });
      expect(pass.useCount).toBe(1);
    });

    it('a different idempotency key after consumption fails as PASS_USED, not as a duplicate success', async () => {
      const { rawToken, gate, guardUser } = await setupGateAndPass(prisma, { maxUses: 1 });
      const token = await accessTokenFor(app, guardUser.email);

      await confirmEntry(token, gate.id, rawToken, 'MATCHED', randomUUID());
      const differentKey = await confirmEntry(token, gate.id, rawToken, 'MATCHED', randomUUID());

      expect(differentKey.body.decision).toBe('DENIED');
      expect(differentKey.body.reason).toBe('PASS_USED');
    });
  });

  describe('concurrency', () => {
    it('two simultaneous confirmations of the same SINGLE_USE pass produce exactly one success', async () => {
      const { rawToken, gate, guardUser, accessPass } = await setupGateAndPass(prisma, {
        maxUses: 1,
      });
      const token = await accessTokenFor(app, guardUser.email);

      const [a, b] = await Promise.all([
        confirmEntry(token, gate.id, rawToken, 'MATCHED', randomUUID()),
        confirmEntry(token, gate.id, rawToken, 'MATCHED', randomUUID()),
      ]);

      const decisions = [a.body.decision, b.body.decision].sort();
      expect(decisions).toEqual(['AUTHORIZED', 'DENIED']);

      const events = await prisma.accessEvent.findMany({
        where: { accessPassId: accessPass.id, eventType: 'ENTRY' },
      });
      expect(events).toHaveLength(1);

      const pass = await prisma.accessPass.findUniqueOrThrow({ where: { id: accessPass.id } });
      expect(pass.useCount).toBe(1);
      expect(pass.status).toBe('USED');
    });
  });

  describe('DAY_PASS semantics', () => {
    it('supports entry, exit, and re-entry during the valid window without max-use exhaustion', async () => {
      const { rawToken, gate, guardUser, accessPass } = await setupGateAndPass(prisma, {
        maxUses: null,
        validFrom: minutesFromNow(-60),
        validUntil: minutesFromNow(600),
      });
      const token = await accessTokenFor(app, guardUser.email);

      const entry1 = await confirmEntry(token, gate.id, rawToken, 'MATCHED', randomUUID());
      expect(entry1.body.decision).toBe('AUTHORIZED');

      const exit1 = await confirmExit(token, gate.id, rawToken, randomUUID());
      expect(exit1.body.decision).toBe('CONFIRMED');

      const entry2 = await confirmEntry(token, gate.id, rawToken, 'MATCHED', randomUUID());
      expect(entry2.body.decision).toBe('AUTHORIZED');

      const exit2 = await confirmExit(token, gate.id, rawToken, randomUUID());
      expect(exit2.body.decision).toBe('CONFIRMED');

      const pass = await prisma.accessPass.findUniqueOrThrow({ where: { id: accessPass.id } });
      expect(pass.status).toBe('ACTIVE');
      expect(pass.useCount).toBe(2);
    });

    it('rejects re-entry once the DAY_PASS has expired', async () => {
      const { rawToken, gate, guardUser } = await setupGateAndPass(prisma, {
        maxUses: null,
        validFrom: minutesFromNow(-120),
        validUntil: minutesFromNow(-60),
      });
      const token = await accessTokenFor(app, guardUser.email);

      const response = await confirmEntry(token, gate.id, rawToken, 'MATCHED', randomUUID());
      expect(response.body.decision).toBe('DENIED');
      expect(response.body.reason).toBe('PASS_EXPIRED');
    });
  });

  describe('exit', () => {
    it('rejects exit for a visitor who never entered', async () => {
      const { rawToken, gate, guardUser } = await setupGateAndPass(prisma, {
        maxUses: null,
        validFrom: minutesFromNow(-60),
        validUntil: minutesFromNow(600),
      });
      const token = await accessTokenFor(app, guardUser.email);

      const response = await confirmExit(token, gate.id, rawToken, randomUUID());
      expect(response.body.decision).toBe('NOT_INSIDE');
    });

    it('a double-exit with a fresh idempotency key is rejected as NOT_INSIDE (not a phantom second exit)', async () => {
      const { rawToken, gate, guardUser } = await setupGateAndPass(prisma, {
        maxUses: null,
        validFrom: minutesFromNow(-60),
        validUntil: minutesFromNow(600),
      });
      const token = await accessTokenFor(app, guardUser.email);

      await confirmEntry(token, gate.id, rawToken, 'MATCHED', randomUUID());
      await confirmExit(token, gate.id, rawToken, randomUUID());
      const secondExit = await confirmExit(token, gate.id, rawToken, randomUUID());

      expect(secondExit.body.decision).toBe('NOT_INSIDE');
    });

    it('a retried exit with the same idempotency key is idempotent (returns the same success)', async () => {
      const { rawToken, gate, guardUser, accessPass } = await setupGateAndPass(prisma, {
        maxUses: null,
        validFrom: minutesFromNow(-60),
        validUntil: minutesFromNow(600),
      });
      const token = await accessTokenFor(app, guardUser.email);
      const exitKey = randomUUID();

      await confirmEntry(token, gate.id, rawToken, 'MATCHED', randomUUID());
      const first = await confirmExit(token, gate.id, rawToken, exitKey);
      const retry = await confirmExit(token, gate.id, rawToken, exitKey);

      expect(first.body.decision).toBe('CONFIRMED');
      expect(retry.body.decision).toBe('CONFIRMED');
      expect(retry.body.event.id).toBe(first.body.event.id);

      const exitEvents = await prisma.accessEvent.findMany({
        where: { accessPassId: accessPass.id, eventType: 'EXIT' },
      });
      expect(exitEvents).toHaveLength(1);
    });

    it('does not increment useCount, and a SINGLE_USE pass remains USED after exit', async () => {
      const { rawToken, gate, guardUser, accessPass } = await setupGateAndPass(prisma, {
        maxUses: 1,
      });
      const token = await accessTokenFor(app, guardUser.email);

      await confirmEntry(token, gate.id, rawToken, 'MATCHED', randomUUID());
      await confirmExit(token, gate.id, rawToken, randomUUID());

      const pass = await prisma.accessPass.findUniqueOrThrow({ where: { id: accessPass.id } });
      expect(pass.useCount).toBe(1);
      expect(pass.status).toBe('USED');
    });
  });

  describe('tenant isolation', () => {
    it('a token from Organization A cannot be confirmed through Organization B gate', async () => {
      const { rawToken } = await setupGateAndPass(prisma);
      const { gate: otherGate, user: otherGuard } = await createGuardWithGate(prisma);
      const token = await accessTokenFor(app, otherGuard.email);

      const response = await confirmEntry(token, otherGate.id, rawToken, 'MATCHED', randomUUID());
      expect(response.body.decision).toBe('WRONG_ORGANIZATION');

      const events = await prisma.accessEvent.count({});
      expect(events).toBe(0);
    });
  });

  describe('rate limiting', () => {
    it('does not let two different guards on the same network share one authenticated bucket', async () => {
      const { gate, guardUser } = await setupGateAndPass(prisma);
      const { user: otherGuard } = await createGuardWithGate(prisma, undefined);
      // Different org's gate is fine here — the point is purely whether
      // the rate-limit bucket is shared, not authorization; each guard
      // hits their own assigned gate.
      const otherGateAssignment = await prisma.guardGateAssignment.findFirstOrThrow({
        where: { membership: { userId: otherGuard.id } },
      });

      const guardToken = await accessTokenFor(app, guardUser.email);
      const otherGuardToken = await accessTokenFor(app, otherGuard.email);

      // Exhaust guard A's entries bucket (60/5min) with cheap,
      // invalid-token requests — supertest requests all originate from
      // the same test-runner IP, so this only proves isolation if the
      // limiter keys by authenticated user, not bare IP.
      let last = { status: 0 };
      for (let i = 0; i < 60; i += 1) {
        last = await confirmEntry(guardToken, gate.id, 'invalid-token', 'MATCHED', randomUUID());
      }
      expect(last.status).toBe(201);

      const guardExhausted = await confirmEntry(
        guardToken,
        gate.id,
        'invalid-token',
        'MATCHED',
        randomUUID(),
      );
      expect(guardExhausted.status).toBe(429);

      // Guard B, same IP, own bucket — unaffected by guard A's exhaustion.
      const otherGuardResponse = await confirmEntry(
        otherGuardToken,
        otherGateAssignment.gateId,
        'invalid-token',
        'MATCHED',
        randomUUID(),
      );
      expect(otherGuardResponse.status).toBe(201);
    });
  });

  describe('regression: unrelated fixtures still usable', () => {
    it('creates organizations/visitors independently without cross-contamination', async () => {
      const orgA = await createOrganization(prisma);
      const orgB = await createOrganization(prisma);
      const visitorA = await createVisitor(prisma, orgA.id);
      const visitorB = await createVisitor(prisma, orgB.id);
      expect(visitorA.organizationId).not.toBe(visitorB.organizationId);
    });
  });
});
