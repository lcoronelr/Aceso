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
  createAccessPass,
  createGate,
  createGuardWithGate,
  createInvitation,
  createOrganization,
  createRecurrenceRule,
  createResidentWithUnit,
  createUserWithMembership,
  createVisitor,
  setupGateAndPass,
} from './utils/fixtures.js';
import { accessTokenFor } from './utils/auth.js';
import { computeAccessDecision } from '../src/security/access-decision.util.js';
import { computeTodaysRecurringWindowUtc } from '../src/common/timezone.util.js';

function minutesFromNow(minutes: number): Date {
  return new Date(Date.now() + minutes * 60 * 1000);
}

/**
 * A fixed-offset IANA zone (Etc/GMT±N) in which the local time right now
 * is 12:xx. Recurring-access fixtures use it as the community time zone,
 * so a 06:00–18:00 window holds "now" with hours of margin and the local
 * date cannot change during a test — whatever the real clock says. The
 * API and PostgreSQL both keep using the real clock (no time faking);
 * only the community's time zone, a per-community setting, is chosen.
 * Exact boundaries (23:59:30, midnight) are covered with explicit
 * instants in "recurring window boundaries" below.
 */
function middayTimeZone(now = new Date()): string {
  const offset = 12 - now.getUTCHours(); // -11..+12; Etc/GMT signs are inverted
  return offset === 0 ? 'Etc/GMT' : `Etc/GMT${offset > 0 ? '-' : '+'}${Math.abs(offset)}`;
}

/** Local day of week (0=Sun..6=Sat) now, in the given zone. */
function localDayOfWeek(timeZone: string, now = new Date()): number {
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' }).format(now);
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(weekday);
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

    it('concurrent retries with the SAME key record, audit, and notify the entry exactly once', async () => {
      const { rawToken, gate, guardUser, accessPass, resident } = await setupGateAndPass(prisma, {
        maxUses: null,
      });
      const token = await accessTokenFor(app, guardUser.email);
      const key = randomUUID();

      const responses = await Promise.all(
        Array.from({ length: 6 }, () => confirmEntry(token, gate.id, rawToken, 'MATCHED', key)),
      );

      const eventIds = new Set(responses.map((response) => response.body.event?.id));
      expect(
        responses.map((response) => [
          response.status,
          response.body.decision ?? response.body.error?.code,
        ]),
      ).toEqual(Array.from({ length: 6 }, () => [201, 'AUTHORIZED']));
      expect(eventIds.size).toBe(1);
      expect(
        await prisma.accessEvent.count({
          where: { accessPassId: accessPass.id, eventType: 'ENTRY' },
        }),
      ).toBe(1);
      expect(await prisma.auditEvent.count({ where: { action: 'ENTRY_CONFIRMED' } })).toBe(1);
      expect(
        await prisma.notification.count({
          where: { recipientUserId: resident.id, type: 'VISITOR_ENTERED' },
        }),
      ).toBe(1);
    });
  });

  describe('DAY_PASS semantics', () => {
    it('supports repeated entry during the valid window without max-use exhaustion', async () => {
      const { rawToken, gate, guardUser, accessPass } = await setupGateAndPass(prisma, {
        maxUses: null,
        validFrom: minutesFromNow(-60),
        validUntil: minutesFromNow(600),
      });
      const token = await accessTokenFor(app, guardUser.email);

      const entry1 = await confirmEntry(token, gate.id, rawToken, 'MATCHED', randomUUID());
      expect(entry1.body.decision).toBe('AUTHORIZED');

      const entry2 = await confirmEntry(token, gate.id, rawToken, 'MATCHED', randomUUID());
      expect(entry2.body.decision).toBe('AUTHORIZED');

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

  describe('recurring access (Phase 8)', () => {
    it("AUTHORIZES a scan and entry when now is within today's scheduled window", async () => {
      const timeZone = middayTimeZone();
      const rule = { daysOfWeek: [localDayOfWeek(timeZone)], startTime: '06:00', endTime: '18:00' };

      const { accessPass, rawToken, gate, guardUser } = await setupGateAndPassWithRecurrence(
        rule,
        { maxUses: null },
        timeZone,
      );
      const guardToken = await accessTokenFor(app, guardUser.email);

      const scanResponse = await scan(guardToken, gate.id, rawToken);
      expect(scanResponse.status).toBe(201);
      expect(scanResponse.body.decision).toBe('AUTHORIZED');
      expect(scanResponse.body.pass.recurrence).toEqual({
        daysOfWeek: rule.daysOfWeek,
        startTime: rule.startTime,
        endTime: rule.endTime,
        maxVisits: null,
      });

      const entryResponse = await confirmEntry(
        guardToken,
        gate.id,
        rawToken,
        'MATCHED',
        randomUUID(),
      );
      expect(entryResponse.status).toBe(201);
      expect(entryResponse.body.decision).toBe('AUTHORIZED');

      const fresh = await prisma.accessPass.findUniqueOrThrow({ where: { id: accessPass.id } });
      expect(fresh.useCount).toBe(1);
      // maxUses stays null (unlimited, no maxVisits cap on this fixture) — same mechanism as DAY_PASS.
      expect(fresh.status).toBe('ACTIVE');
    });

    it("DENIES with OUTSIDE_RECURRING_SCHEDULE when today isn't a scheduled day", async () => {
      const timeZone = middayTimeZone();
      const wrongDay = (localDayOfWeek(timeZone) + 1) % 7;

      const { rawToken, gate, guardUser } = await setupGateAndPassWithRecurrence(
        { daysOfWeek: [wrongDay], startTime: '00:00', endTime: '23:59' },
        { maxUses: null },
        timeZone,
      );
      const guardToken = await accessTokenFor(app, guardUser.email);

      const scanResponse = await scan(guardToken, gate.id, rawToken);
      expect(scanResponse.status).toBe(201);
      expect(scanResponse.body.decision).toBe('DENIED');
      expect(scanResponse.body.reason).toBe('OUTSIDE_RECURRING_SCHEDULE');

      const entryResponse = await confirmEntry(
        guardToken,
        gate.id,
        rawToken,
        'MATCHED',
        randomUUID(),
      );
      expect(entryResponse.status).toBe(201);
      expect(entryResponse.body.decision).toBe('DENIED');
      expect(entryResponse.body.reason).toBe('OUTSIDE_RECURRING_SCHEDULE');

      const events = await prisma.accessEvent.findMany({ where: { eventType: 'DENIED' } });
      expect(events).toHaveLength(1);
      expect(events[0]?.decisionReason).toBe('OUTSIDE_RECURRING_SCHEDULE');
    });

    it.each([
      ['has already ended', { startTime: '00:00', endTime: '06:00' }],
      ['has not started yet', { startTime: '18:00', endTime: '23:59' }],
    ])("DENIES with OUTSIDE_RECURRING_SCHEDULE when today's window %s", async (_label, window) => {
      const timeZone = middayTimeZone();
      const { rawToken, gate, guardUser, accessPass } = await setupGateAndPassWithRecurrence(
        { daysOfWeek: [localDayOfWeek(timeZone)], ...window },
        { maxUses: null },
        timeZone,
      );
      const guardToken = await accessTokenFor(app, guardUser.email);

      const scanResponse = await scan(guardToken, gate.id, rawToken);
      expect(scanResponse.status).toBe(201);
      expect(scanResponse.body.decision).toBe('DENIED');
      expect(scanResponse.body.reason).toBe('OUTSIDE_RECURRING_SCHEDULE');

      // The atomic redemption's own SQL window check agrees: nothing is consumed.
      const entry = await confirmEntry(guardToken, gate.id, rawToken, 'MATCHED', randomUUID());
      expect(entry.body).toMatchObject({
        decision: 'DENIED',
        reason: 'OUTSIDE_RECURRING_SCHEDULE',
      });
      const fresh = await prisma.accessPass.findUniqueOrThrow({ where: { id: accessPass.id } });
      expect(fresh.useCount).toBe(0);
    });

    it('a non-recurring pass is unaffected by the recurring-schedule check', async () => {
      const { rawToken, gate, guardUser } = await setupGateAndPass(prisma);
      const guardToken = await accessTokenFor(app, guardUser.email);

      const scanResponse = await scan(guardToken, gate.id, rawToken);
      expect(scanResponse.status).toBe(201);
      expect(scanResponse.body.decision).toBe('AUTHORIZED');
      expect(scanResponse.body.pass.recurrence).toBeNull();
    });

    it('maxVisits exhausts the pass exactly like maxUses does for other pass types', async () => {
      const timeZone = middayTimeZone();
      const rule = {
        daysOfWeek: [localDayOfWeek(timeZone)],
        startTime: '06:00',
        endTime: '18:00',
        maxVisits: 1,
      };

      const { rawToken, gate, guardUser, accessPass } = await setupGateAndPassWithRecurrence(
        rule,
        { maxUses: 1 },
        timeZone,
      );
      const guardToken = await accessTokenFor(app, guardUser.email);

      const first = await confirmEntry(guardToken, gate.id, rawToken, 'MATCHED', randomUUID());
      expect(first.status).toBe(201);
      expect(first.body.decision).toBe('AUTHORIZED');

      const second = await confirmEntry(guardToken, gate.id, rawToken, 'MATCHED', randomUUID());
      expect(second.status).toBe(201);
      expect(second.body.decision).toBe('DENIED');
      expect(second.body.reason).toBe('PASS_USED');

      const fresh = await prisma.accessPass.findUniqueOrThrow({ where: { id: accessPass.id } });
      expect(fresh.status).toBe('USED');
    });

    it('concurrent confirmations of a recurring pass with maxVisits 1 admit exactly once', async () => {
      const timeZone = middayTimeZone();
      const { rawToken, gate, guardUser, accessPass } = await setupGateAndPassWithRecurrence(
        {
          daysOfWeek: [localDayOfWeek(timeZone)],
          startTime: '06:00',
          endTime: '18:00',
          maxVisits: 1,
        },
        { maxUses: 1 },
        timeZone,
      );
      const guardToken = await accessTokenFor(app, guardUser.email);

      const decisions = (
        await Promise.all(
          Array.from({ length: 4 }, () =>
            confirmEntry(guardToken, gate.id, rawToken, 'MATCHED', randomUUID()),
          ),
        )
      )
        .map((response) => response.body.decision)
        .sort();

      expect(decisions).toEqual(['AUTHORIZED', 'DENIED', 'DENIED', 'DENIED']);
      expect(
        await prisma.accessEvent.count({
          where: { accessPassId: accessPass.id, eventType: 'ENTRY' },
        }),
      ).toBe(1);
    });

    /**
     * Exact boundaries with explicit instants. Both clocks the API uses are
     * checked at the same instant: the JavaScript decision
     * (computeAccessDecision, which also drives the scan) and PostgreSQL's
     * window predicate from the atomic redemption UPDATE, evaluated here
     * with that instant in place of now().
     */
    describe('recurring window boundaries (deterministic instants)', () => {
      // America/Managua is UTC-6 with no DST, so local = UTC - 6h.
      const MANAGUA = 'America/Managua';
      const MONDAY = 1;
      const TUESDAY = 2;
      const managua = (isoLocal: string) => new Date(`${isoLocal}-06:00`);
      // 2026-11-09 is a Monday.
      const pass = (daysOfWeek: number[], startTime: string, endTime: string) => ({
        status: 'ACTIVE' as const,
        validFrom: managua('2026-11-01T00:00:00'),
        validUntil: managua('2026-12-31T00:00:00'),
        revokedAt: null,
        recurrenceRule: { daysOfWeek, startTime, endTime },
        organizationTimezone: MANAGUA,
      });

      async function bothClocksAgree(
        daysOfWeek: number[],
        startTime: string,
        endTime: string,
        at: Date,
      ): Promise<boolean> {
        const decision = computeAccessDecision(
          pass(daysOfWeek, startTime, endTime),
          { status: 'ACTIVE' },
          at,
        );
        const window = computeTodaysRecurringWindowUtc(
          { daysOfWeek, startTime, endTime },
          MANAGUA,
          at,
        );
        // The same predicate as SecurityService's redemption UPDATE, with `at` for now().
        const [row] = await prisma.$queryRaw<{ inside: boolean }[]>`
          SELECT ${at}::timestamptz BETWEEN ${window?.windowStart ?? new Date(0)}::timestamptz
            AND ${window?.windowEnd ?? new Date(0)}::timestamptz AS inside`;
        expect(decision.decision === 'AUTHORIZED').toBe(row!.inside);
        return row!.inside;
      }

      it('admits through the last minute of a window ending at 23:59, inclusive', async () => {
        expect(
          await bothClocksAgree([MONDAY], '18:00', '23:59', managua('2026-11-09T23:58:59')),
        ).toBe(true);
        expect(
          await bothClocksAgree([MONDAY], '18:00', '23:59', managua('2026-11-09T23:59:00')),
        ).toBe(true);
      });

      it('denies at 23:59:30, after a window ending at 23:59 has closed', async () => {
        expect(
          await bothClocksAgree([MONDAY], '18:00', '23:59', managua('2026-11-09T23:59:30')),
        ).toBe(false);
        expect(
          await bothClocksAgree([MONDAY], '00:00', '23:59', managua('2026-11-09T23:59:30')),
        ).toBe(false);
      });

      it('crossing midnight moves to the next local day’s schedule', async () => {
        const justAfterMidnight = managua('2026-11-10T00:00:30'); // Tuesday
        expect(await bothClocksAgree([MONDAY], '00:00', '23:59', justAfterMidnight)).toBe(false);
        expect(await bothClocksAgree([MONDAY, TUESDAY], '00:00', '23:59', justAfterMidnight)).toBe(
          true,
        );
        expect(await bothClocksAgree([TUESDAY], '00:00', '23:59', justAfterMidnight)).toBe(true);
        // The UTC date is already Tuesday at 18:00 local Monday; the local day decides.
        expect(
          await bothClocksAgree([MONDAY], '17:00', '23:59', managua('2026-11-09T18:30:00')),
        ).toBe(true);
        expect(
          await bothClocksAgree([TUESDAY], '17:00', '23:59', managua('2026-11-09T18:30:00')),
        ).toBe(false);
      });

      it('treats the start minute as inclusive', async () => {
        expect(
          await bothClocksAgree([MONDAY], '07:00', '16:00', managua('2026-11-09T06:59:59')),
        ).toBe(false);
        expect(
          await bothClocksAgree([MONDAY], '07:00', '16:00', managua('2026-11-09T07:00:00')),
        ).toBe(true);
      });
    });

    /** Same bundle setupGateAndPass builds, plus a RecurrenceRule attached to the pass. */
    async function setupGateAndPassWithRecurrence(
      rule: { daysOfWeek: number[]; startTime: string; endTime: string; maxVisits?: number },
      passOverrides: Parameters<typeof setupGateAndPass>[1] = {},
      timeZone?: string,
    ) {
      const { organization, unit, user: resident } = await createResidentWithUnit(prisma);
      if (timeZone) {
        await prisma.organization.update({
          where: { id: organization.id },
          data: { timezone: timeZone },
        });
      }
      const recurrenceRule = await createRecurrenceRule(prisma, organization.id, rule);
      const { invitation } = await createInvitation(prisma, organization.id, unit.id, resident.id, {
        status: 'REGISTERED',
      });
      const visitor = await createVisitor(prisma, organization.id);
      const { accessPass, rawToken } = await createAccessPass(
        prisma,
        organization.id,
        invitation.id,
        visitor.id,
        unit.id,
        { ...passOverrides, recurrenceRuleId: recurrenceRule.id },
      );
      const { user: guardUser, gate } = await createGuardWithGate(prisma, organization.id);
      return {
        organization,
        unit,
        resident,
        invitation,
        visitor,
        accessPass,
        rawToken,
        guardUser,
        gate,
      };
    }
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
