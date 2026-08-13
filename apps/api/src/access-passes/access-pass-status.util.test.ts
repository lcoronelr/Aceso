import { describe, expect, it } from 'vitest';
import {
  computeEffectivePassStatus,
  computePassResolutionState,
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
