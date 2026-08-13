import { describe, expect, it } from 'vitest';
import { computeEffectiveStatus, computeTokenResolutionState } from './invitation-status.util.js';

const NOW = new Date('2026-08-20T12:00:00.000Z');
const PAST = new Date('2026-08-19T12:00:00.000Z');
const FUTURE = new Date('2026-08-21T12:00:00.000Z');

describe('computeEffectiveStatus', () => {
  it('is REVOKED when revokedAt is set, regardless of status', () => {
    const status = computeEffectiveStatus(
      { status: 'PENDING_REGISTRATION', validFrom: PAST, validUntil: FUTURE, revokedAt: PAST },
      NOW,
    );
    expect(status).toBe('REVOKED');
  });

  it('is REVOKED when status is REVOKED even without revokedAt (defensive)', () => {
    const status = computeEffectiveStatus(
      { status: 'REVOKED', validFrom: PAST, validUntil: FUTURE, revokedAt: null },
      NOW,
    );
    expect(status).toBe('REVOKED');
  });

  it('is REGISTERED when status is REGISTERED', () => {
    const status = computeEffectiveStatus(
      { status: 'REGISTERED', validFrom: PAST, validUntil: FUTURE, revokedAt: null },
      NOW,
    );
    expect(status).toBe('REGISTERED');
  });

  it('is EXPIRED once now is past validUntil', () => {
    const status = computeEffectiveStatus(
      { status: 'PENDING_REGISTRATION', validFrom: PAST, validUntil: PAST, revokedAt: null },
      NOW,
    );
    expect(status).toBe('EXPIRED');
  });

  it('is NOT_ACTIVE_YET when now is before validFrom', () => {
    const status = computeEffectiveStatus(
      { status: 'PENDING_REGISTRATION', validFrom: FUTURE, validUntil: FUTURE, revokedAt: null },
      NOW,
    );
    expect(status).toBe('NOT_ACTIVE_YET');
  });

  it('is PENDING_REGISTRATION within the validity window', () => {
    const status = computeEffectiveStatus(
      { status: 'PENDING_REGISTRATION', validFrom: PAST, validUntil: FUTURE, revokedAt: null },
      NOW,
    );
    expect(status).toBe('PENDING_REGISTRATION');
  });

  it('treats the exact validUntil instant as still valid (boundary)', () => {
    const status = computeEffectiveStatus(
      { status: 'PENDING_REGISTRATION', validFrom: PAST, validUntil: NOW, revokedAt: null },
      NOW,
    );
    expect(status).toBe('PENDING_REGISTRATION');
  });

  it('treats the exact validFrom instant as already active (boundary)', () => {
    const status = computeEffectiveStatus(
      { status: 'PENDING_REGISTRATION', validFrom: NOW, validUntil: FUTURE, revokedAt: null },
      NOW,
    );
    expect(status).toBe('PENDING_REGISTRATION');
  });
});

describe('computeTokenResolutionState', () => {
  it('is REVOKED when revoked', () => {
    const state = computeTokenResolutionState(
      { status: 'PENDING_REGISTRATION', validFrom: PAST, revokedAt: PAST },
      FUTURE,
      NOW,
    );
    expect(state).toBe('REVOKED');
  });

  it('is EXPIRED once the token itself has expired', () => {
    const state = computeTokenResolutionState(
      { status: 'PENDING_REGISTRATION', validFrom: PAST, revokedAt: null },
      PAST,
      NOW,
    );
    expect(state).toBe('EXPIRED');
  });

  it('is NOT_ACTIVE_YET before validFrom', () => {
    const state = computeTokenResolutionState(
      { status: 'PENDING_REGISTRATION', validFrom: FUTURE, revokedAt: null },
      FUTURE,
      NOW,
    );
    expect(state).toBe('NOT_ACTIVE_YET');
  });

  it('is VALID within the window', () => {
    const state = computeTokenResolutionState(
      { status: 'PENDING_REGISTRATION', validFrom: PAST, revokedAt: null },
      FUTURE,
      NOW,
    );
    expect(state).toBe('VALID');
  });

  it('prefers REVOKED over EXPIRED when both are true', () => {
    const state = computeTokenResolutionState(
      { status: 'PENDING_REGISTRATION', validFrom: PAST, revokedAt: PAST },
      PAST,
      NOW,
    );
    expect(state).toBe('REVOKED');
  });

  it('is REGISTERED once the invitation has been registered', () => {
    const state = computeTokenResolutionState(
      { status: 'REGISTERED', validFrom: PAST, revokedAt: null },
      FUTURE,
      NOW,
    );
    expect(state).toBe('REGISTERED');
  });

  it('prefers REGISTERED even past the token expiry (registration already happened)', () => {
    const state = computeTokenResolutionState(
      { status: 'REGISTERED', validFrom: PAST, revokedAt: null },
      PAST,
      NOW,
    );
    expect(state).toBe('REGISTERED');
  });
});
