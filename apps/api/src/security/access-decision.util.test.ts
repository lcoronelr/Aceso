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
