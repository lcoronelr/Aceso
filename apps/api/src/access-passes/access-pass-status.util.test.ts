import { describe, expect, it } from 'vitest';
import {
  computeEffectivePassStatus,
  computePassResolutionState,
  latestGateAttempt,
  toAccessPassSummary,
} from './access-pass-status.util.js';

const NOW = new Date('2026-08-20T12:00:00.000Z');
const PAST = new Date('2026-08-19T12:00:00.000Z');
const FUTURE = new Date('2026-08-21T12:00:00.000Z');

describe('computeEffectivePassStatus', () => {
  it('is REVOKED when revokedAt is set, regardless of status', () => {
    const status = computeEffectivePassStatus(
      { status: 'ACTIVE', validFrom: PAST, validUntil: FUTURE, revokedAt: PAST },
      NOW,
    );
    expect(status).toBe('REVOKED');
  });

  it('is REVOKED when status is REVOKED even without revokedAt (defensive)', () => {
    const status = computeEffectivePassStatus(
      { status: 'REVOKED', validFrom: PAST, validUntil: FUTURE, revokedAt: null },
      NOW,
    );
    expect(status).toBe('REVOKED');
  });

  it('is USED when status is USED', () => {
    const status = computeEffectivePassStatus(
      { status: 'USED', validFrom: PAST, validUntil: FUTURE, revokedAt: null },
      NOW,
    );
    expect(status).toBe('USED');
  });

  it('is EXPIRED once now is past validUntil', () => {
    const status = computeEffectivePassStatus(
      { status: 'ACTIVE', validFrom: PAST, validUntil: PAST, revokedAt: null },
      NOW,
    );
    expect(status).toBe('EXPIRED');
  });

  it('is NOT_ACTIVE_YET when now is before validFrom', () => {
    const status = computeEffectivePassStatus(
      { status: 'ACTIVE', validFrom: FUTURE, validUntil: FUTURE, revokedAt: null },
      NOW,
    );
    expect(status).toBe('NOT_ACTIVE_YET');
  });

  it('is ACTIVE within the validity window', () => {
    const status = computeEffectivePassStatus(
      { status: 'ACTIVE', validFrom: PAST, validUntil: FUTURE, revokedAt: null },
      NOW,
    );
    expect(status).toBe('ACTIVE');
  });

  it('treats the exact validUntil instant as still active (boundary)', () => {
    const status = computeEffectivePassStatus(
      { status: 'ACTIVE', validFrom: PAST, validUntil: NOW, revokedAt: null },
      NOW,
    );
    expect(status).toBe('ACTIVE');
  });

  it('treats the exact validFrom instant as already active (boundary)', () => {
    const status = computeEffectivePassStatus(
      { status: 'ACTIVE', validFrom: NOW, validUntil: FUTURE, revokedAt: null },
      NOW,
    );
    expect(status).toBe('ACTIVE');
  });
});

describe('computePassResolutionState', () => {
  it('maps ACTIVE to VALID', () => {
    const state = computePassResolutionState(
      { status: 'ACTIVE', validFrom: PAST, validUntil: FUTURE, revokedAt: null },
      NOW,
    );
    expect(state).toBe('VALID');
  });

  it('reports REVOKED as-is', () => {
    const state = computePassResolutionState(
      { status: 'ACTIVE', validFrom: PAST, validUntil: FUTURE, revokedAt: PAST },
      NOW,
    );
    expect(state).toBe('REVOKED');
  });

  it('reports USED as-is', () => {
    const state = computePassResolutionState(
      { status: 'USED', validFrom: PAST, validUntil: FUTURE, revokedAt: null },
      NOW,
    );
    expect(state).toBe('USED');
  });

  it('reports EXPIRED as-is', () => {
    const state = computePassResolutionState(
      { status: 'ACTIVE', validFrom: PAST, validUntil: PAST, revokedAt: null },
      NOW,
    );
    expect(state).toBe('EXPIRED');
  });

  it('reports NOT_ACTIVE_YET as-is', () => {
    const state = computePassResolutionState(
      { status: 'ACTIVE', validFrom: FUTURE, validUntil: FUTURE, revokedAt: null },
      NOW,
    );
    expect(state).toBe('NOT_ACTIVE_YET');
  });
});

describe('latestGateAttempt / toAccessPassSummary', () => {
  const at = (iso: string) => new Date(iso);
  let seq = 0;
  const event = (
    eventType: 'ENTRY' | 'DENIED' | 'EXIT',
    occurredAt: string,
    decisionReason: Parameters<typeof latestGateAttempt>[0][number]['decisionReason'] = null,
    overrides: { id?: string; createdAt?: string } = {},
  ) => ({
    id: overrides.id ?? `event-${String(++seq).padStart(3, '0')}`,
    eventType,
    occurredAt: at(occurredAt),
    createdAt: at(overrides.createdAt ?? occurredAt),
    decisionReason,
  });
  const activePass = {
    status: 'ACTIVE' as const,
    validFrom: at('2026-11-06T00:00:00Z'),
    validUntil: at('2026-11-07T00:00:00Z'),
    revokedAt: null,
  };
  const now = at('2026-11-06T18:00:00Z');

  it('reports no attempt when nothing was recorded', () => {
    expect(latestGateAttempt([])).toBeNull();
    expect(toAccessPassSummary(activePass, [], now)).toMatchObject({
      status: 'ACTIVE',
      latestAttempt: null,
    });
  });

  it('maps ID denials to resident-facing reasons without changing the pass status', () => {
    for (const [reason, expected] of [
      ['IDENTITY_NOT_PRESENTED', 'ID_NOT_PRESENTED'],
      ['IDENTITY_MISMATCH', 'ID_MISMATCH'],
    ] as const) {
      const summary = toAccessPassSummary(
        activePass,
        [event('DENIED', '2026-11-06T15:00:00Z', reason)],
        now,
      );
      expect(summary.status).toBe('ACTIVE');
      expect(summary.latestAttempt).toEqual({
        outcome: 'DENIED',
        occurredAt: '2026-11-06T15:00:00.000Z',
        reason: expected,
      });
    }
  });

  it('never discloses a blocklist denial as such to the host', () => {
    expect(
      latestGateAttempt([event('DENIED', '2026-11-06T15:00:00Z', 'VISITOR_BLOCKED')])?.reason,
    ).toBe('DECLINED_AT_GATE');
  });

  it('lets a successful retry supersede the denial, and a later denial supersede the entry', () => {
    const denied = event('DENIED', '2026-11-06T15:00:00Z', 'IDENTITY_NOT_PRESENTED');
    const entered = event('ENTRY', '2026-11-06T15:02:00Z');
    expect(latestGateAttempt([denied, entered])).toMatchObject({ outcome: 'ENTRY', reason: null });
    const laterDenial = event('DENIED', '2026-11-06T16:00:00Z', 'IDENTITY_MISMATCH');
    expect(latestGateAttempt([entered, laterDenial, denied])).toMatchObject({
      outcome: 'DENIED',
      reason: 'ID_MISMATCH',
    });
  });

  it('ignores exit events and orders equal timestamps deterministically', () => {
    const tie = '2026-11-06T15:00:00Z';
    const a = event('DENIED', tie, 'IDENTITY_NOT_PRESENTED', { id: 'a', createdAt: tie });
    const b = event('ENTRY', tie, null, { id: 'b', createdAt: tie });
    expect(latestGateAttempt([a, b])?.outcome).toBe('ENTRY');
    expect(latestGateAttempt([b, a])?.outcome).toBe('ENTRY');
    // createdAt breaks the tie before id.
    const c = event('DENIED', tie, 'IDENTITY_MISMATCH', {
      id: 'a',
      createdAt: '2026-11-06T15:00:01Z',
    });
    expect(latestGateAttempt([b, c])?.outcome).toBe('DENIED');
    expect(latestGateAttempt([event('EXIT', '2026-11-06T17:00:00Z'), a])?.outcome).toBe('DENIED');
  });

  it('keeps revoked, expired, and used statuses independent of the latest attempt', () => {
    const entry = [event('ENTRY', '2026-11-06T15:00:00Z')];
    expect(
      toAccessPassSummary({ ...activePass, status: 'REVOKED', revokedAt: now }, entry, now).status,
    ).toBe('REVOKED');
    expect(toAccessPassSummary({ ...activePass, status: 'USED' }, entry, now).status).toBe('USED');
    const expired = toAccessPassSummary(
      activePass,
      [event('DENIED', '2026-11-06T23:00:00Z', 'IDENTITY_NOT_PRESENTED')],
      at('2026-11-08T00:00:00Z'),
    );
    expect(expired).toMatchObject({ status: 'EXPIRED', latestAttempt: { outcome: 'DENIED' } });
  });
});
