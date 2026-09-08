import { describe, expect, it } from 'vitest';
import { computeAccessDecision } from './access-decision.util.js';

const NOW = new Date('2026-01-15T12:00:00.000Z');

function pass(overrides: Partial<Parameters<typeof computeAccessDecision>[0]> = {}) {
  return {
    status: 'ACTIVE' as const,
    validFrom: new Date('2026-01-15T00:00:00.000Z'),
    validUntil: new Date('2026-01-16T00:00:00.000Z'),
    revokedAt: null,
    ...overrides,
  };
}

const ACTIVE_VISITOR = { status: 'ACTIVE' as const };
const BLOCKED_VISITOR = { status: 'BLOCKED' as const };

describe('computeAccessDecision', () => {
  it('returns AUTHORIZED for an active, in-window, non-blocked pass', () => {
    expect(computeAccessDecision(pass(), ACTIVE_VISITOR, NOW)).toEqual({ decision: 'AUTHORIZED' });
  });

  it('returns DENIED/OUTSIDE_VALIDITY before validFrom', () => {
    const p = pass({ validFrom: new Date('2026-01-16T00:00:00.000Z') });
    expect(computeAccessDecision(p, ACTIVE_VISITOR, NOW)).toEqual({
      decision: 'DENIED',
      reason: 'OUTSIDE_VALIDITY',
    });
  });

  it('returns DENIED/PASS_EXPIRED after validUntil', () => {
    const p = pass({ validUntil: new Date('2026-01-14T00:00:00.000Z') });
    expect(computeAccessDecision(p, ACTIVE_VISITOR, NOW)).toEqual({
      decision: 'DENIED',
      reason: 'PASS_EXPIRED',
    });
  });

  it('returns DENIED/PASS_REVOKED for a revoked pass', () => {
    const p = pass({ status: 'REVOKED', revokedAt: NOW });
    expect(computeAccessDecision(p, ACTIVE_VISITOR, NOW)).toEqual({
      decision: 'DENIED',
      reason: 'PASS_REVOKED',
    });
  });

  it('returns DENIED/PASS_USED for a used pass', () => {
    const p = pass({ status: 'USED' });
    expect(computeAccessDecision(p, ACTIVE_VISITOR, NOW)).toEqual({
      decision: 'DENIED',
      reason: 'PASS_USED',
    });
  });

  it('returns DENIED/VISITOR_BLOCKED for a blocked visitor even if the pass is otherwise valid', () => {
    expect(computeAccessDecision(pass(), BLOCKED_VISITOR, NOW)).toEqual({
      decision: 'DENIED',
      reason: 'VISITOR_BLOCKED',
    });
  });

  it('checks blocklist before pass-time validity (blocked wins over expired)', () => {
    const p = pass({ validUntil: new Date('2026-01-14T00:00:00.000Z') });
    expect(computeAccessDecision(p, BLOCKED_VISITOR, NOW)).toEqual({
      decision: 'DENIED',
      reason: 'VISITOR_BLOCKED',
    });
  });

  it('exact-boundary: now === validFrom is AUTHORIZED, not NOT_ACTIVE_YET', () => {
    const p = pass({ validFrom: NOW });
    expect(computeAccessDecision(p, ACTIVE_VISITOR, NOW)).toEqual({ decision: 'AUTHORIZED' });
  });

  it('exact-boundary: now === validUntil is AUTHORIZED, not EXPIRED', () => {
    const p = pass({ validUntil: NOW });
    expect(computeAccessDecision(p, ACTIVE_VISITOR, NOW)).toEqual({ decision: 'AUTHORIZED' });
  });
});

describe('computeAccessDecision — RECURRING schedule', () => {
  // 2026-01-15T12:00:00Z is Thursday 06:00 local in America/Managua (UTC-6, no DST).
  const THURSDAY_NOON_UTC = new Date('2026-01-15T12:00:00.000Z');

  function recurringPass(recurrenceRule: {
    daysOfWeek: number[];
    startTime: string;
    endTime: string;
  }) {
    return pass({
      // A wide outer validFrom/validUntil range so only the recurring
      // window itself is under test, not the outer-range check.
      validFrom: new Date('2026-01-01T00:00:00.000Z'),
      validUntil: new Date('2026-12-31T00:00:00.000Z'),
      recurrenceRule,
      organizationTimezone: 'America/Managua',
    });
  }

  it("AUTHORIZED when now falls within today's scheduled window", () => {
    const p = recurringPass({ daysOfWeek: [4], startTime: '05:00', endTime: '08:00' });
    expect(computeAccessDecision(p, ACTIVE_VISITOR, THURSDAY_NOON_UTC)).toEqual({
      decision: 'AUTHORIZED',
    });
  });

  it('DENIED/OUTSIDE_RECURRING_SCHEDULE when today is not a scheduled day', () => {
    const p = recurringPass({ daysOfWeek: [1], startTime: '00:00', endTime: '23:00' });
    expect(computeAccessDecision(p, ACTIVE_VISITOR, THURSDAY_NOON_UTC)).toEqual({
      decision: 'DENIED',
      reason: 'OUTSIDE_RECURRING_SCHEDULE',
    });
  });

  it('DENIED/OUTSIDE_RECURRING_SCHEDULE when today is scheduled but now is before the daily window', () => {
    const p = recurringPass({ daysOfWeek: [4], startTime: '09:00', endTime: '10:00' });
    expect(computeAccessDecision(p, ACTIVE_VISITOR, THURSDAY_NOON_UTC)).toEqual({
      decision: 'DENIED',
      reason: 'OUTSIDE_RECURRING_SCHEDULE',
    });
  });

  it('DENIED/OUTSIDE_RECURRING_SCHEDULE when today is scheduled but now is after the daily window', () => {
    const p = recurringPass({ daysOfWeek: [4], startTime: '00:00', endTime: '01:00' });
    expect(computeAccessDecision(p, ACTIVE_VISITOR, THURSDAY_NOON_UTC)).toEqual({
      decision: 'DENIED',
      reason: 'OUTSIDE_RECURRING_SCHEDULE',
    });
  });

  it('a non-recurring pass (no recurrenceRule) is never subject to the schedule check', () => {
    const p = pass();
    expect(computeAccessDecision(p, ACTIVE_VISITOR, THURSDAY_NOON_UTC)).toEqual({
      decision: 'AUTHORIZED',
    });
  });

  it('VISITOR_BLOCKED still wins over an in-window recurring pass', () => {
    const p = recurringPass({ daysOfWeek: [4], startTime: '05:00', endTime: '08:00' });
    expect(computeAccessDecision(p, BLOCKED_VISITOR, THURSDAY_NOON_UTC)).toEqual({
      decision: 'DENIED',
      reason: 'VISITOR_BLOCKED',
    });
  });
});
