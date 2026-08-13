import { describe, expect, it } from 'vitest';
import {
  createInvitationSchema,
  listInvitationsQuerySchema,
  revokeInvitationSchema,
} from '../invitations.js';

function futureIso(hoursFromNow: number): string {
  return new Date(Date.now() + hoursFromNow * 60 * 60 * 1000).toISOString();
}

describe('createInvitationSchema', () => {
  it('accepts a minimal valid single-use invitation', () => {
    const result = createInvitationSchema.safeParse({
      unitId: 'unit-1',
      visitorName: 'Juan Perez',
      type: 'SINGLE_USE',
      validFrom: futureIso(1),
      validUntil: futureIso(2),
    });
    expect(result.success).toBe(true);
  });

  it('rejects validUntil before validFrom', () => {
    const result = createInvitationSchema.safeParse({
      unitId: 'unit-1',
      visitorName: 'Juan Perez',
      type: 'SINGLE_USE',
      validFrom: futureIso(2),
      validUntil: futureIso(1),
    });
    expect(result.success).toBe(false);
  });

  it('rejects equal validFrom/validUntil', () => {
    const iso = futureIso(1);
    const result = createInvitationSchema.safeParse({
      unitId: 'unit-1',
      visitorName: 'Juan Perez',
      type: 'SINGLE_USE',
      validFrom: iso,
      validUntil: iso,
    });
    expect(result.success).toBe(false);
  });

  it('rejects invitation types outside the V1 set', () => {
    const result = createInvitationSchema.safeParse({
      unitId: 'unit-1',
      visitorName: 'Juan Perez',
      type: 'RECURRING',
      validFrom: futureIso(1),
      validUntil: futureIso(2),
    });
    expect(result.success).toBe(false);
  });

  it('rejects a non-ISO datetime', () => {
    const result = createInvitationSchema.safeParse({
      unitId: 'unit-1',
      visitorName: 'Juan Perez',
      type: 'SINGLE_USE',
      validFrom: '2026-08-20',
      validUntil: futureIso(2),
    });
    expect(result.success).toBe(false);
  });

  it('uppercases the vehicle plate', () => {
    const result = createInvitationSchema.parse({
      unitId: 'unit-1',
      visitorName: 'Juan Perez',
      type: 'DAY_PASS',
      vehiclePlate: 'm-1234',
      validFrom: futureIso(1),
      validUntil: futureIso(2),
    });
    expect(result.vehiclePlate).toBe('M-1234');
  });

  it('rejects an empty visitor name', () => {
    const result = createInvitationSchema.safeParse({
      unitId: 'unit-1',
      visitorName: '',
      type: 'SINGLE_USE',
      validFrom: futureIso(1),
      validUntil: futureIso(2),
    });
    expect(result.success).toBe(false);
  });
});

describe('listInvitationsQuerySchema', () => {
  it('applies pagination defaults with no status filter', () => {
    const result = listInvitationsQuerySchema.parse({});
    expect(result).toEqual({ page: 1, limit: 25 });
  });

  it('accepts an effective-status filter', () => {
    expect(listInvitationsQuerySchema.safeParse({ status: 'EXPIRED' }).success).toBe(true);
    expect(listInvitationsQuerySchema.safeParse({ status: 'NOT_ACTIVE_YET' }).success).toBe(true);
  });

  it('rejects an unknown status value', () => {
    expect(listInvitationsQuerySchema.safeParse({ status: 'BOGUS' }).success).toBe(false);
  });
});

describe('revokeInvitationSchema', () => {
  it('accepts no reason', () => {
    expect(revokeInvitationSchema.safeParse({}).success).toBe(true);
  });

  it('accepts a reason', () => {
    expect(revokeInvitationSchema.safeParse({ reason: 'No longer needed' }).success).toBe(true);
  });

  it('rejects an empty-string reason', () => {
    expect(revokeInvitationSchema.safeParse({ reason: '' }).success).toBe(false);
  });
});
