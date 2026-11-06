import { describe, expect, it } from 'vitest';
import { createUnitSchema, updateUnitSchema, listUnitsQuerySchema } from '../units.js';
import { createGateSchema, updateGateSchema } from '../gates.js';
import { provisionResidentSchema, assignResidentToUnitSchema } from '../residents.js';
import { provisionGuardSchema } from '../guards.js';
import { activateAccountSchema } from '../activation.js';
import { updateNotificationPreferencesSchema } from '../notifications.js';
import { paginationQuerySchema } from '../pagination.js';

describe('paginationQuerySchema', () => {
  it('applies defaults', () => {
    const result = paginationQuerySchema.parse({});
    expect(result).toEqual({ page: 1, limit: 25 });
  });

  it('caps limit at 100', () => {
    expect(paginationQuerySchema.safeParse({ limit: 500 }).success).toBe(false);
  });

  it('coerces string query params to numbers', () => {
    const result = paginationQuerySchema.parse({ page: '3', limit: '10' });
    expect(result).toEqual({ page: 3, limit: 10 });
  });
});

describe('createUnitSchema', () => {
  it('accepts a minimal valid unit', () => {
    expect(createUnitSchema.safeParse({ code: '34', displayName: 'Casa 34' }).success).toBe(true);
  });

  it('rejects an empty code', () => {
    expect(createUnitSchema.safeParse({ code: '', displayName: 'Casa 34' }).success).toBe(false);
  });
});

describe('updateUnitSchema', () => {
  it('rejects an empty update body', () => {
    expect(updateUnitSchema.safeParse({}).success).toBe(false);
  });

  it('accepts a status-only update', () => {
    expect(updateUnitSchema.safeParse({ status: 'INACTIVE' }).success).toBe(true);
  });
});

describe('listUnitsQuerySchema', () => {
  it('rejects an invalid status filter', () => {
    expect(listUnitsQuerySchema.safeParse({ status: 'DELETED' }).success).toBe(false);
  });
});

describe('createGateSchema / updateGateSchema', () => {
  it('accepts a minimal valid gate', () => {
    expect(createGateSchema.safeParse({ name: 'Entrada Principal', code: 'main' }).success).toBe(
      true,
    );
  });

  it('rejects an empty update body', () => {
    expect(updateGateSchema.safeParse({}).success).toBe(false);
  });
});

describe('provisionResidentSchema', () => {
  it('accepts provisioning without a unit', () => {
    expect(
      provisionResidentSchema.safeParse({ email: 'a@test.local', fullName: 'A B' }).success,
    ).toBe(true);
  });

  it('requires relationshipType when unitId is provided', () => {
    const result = provisionResidentSchema.safeParse({
      email: 'a@test.local',
      fullName: 'A B',
      unitId: 'unit-1',
    });
    expect(result.success).toBe(false);
  });

  it('accepts provisioning with a unit and relationship type', () => {
    const result = provisionResidentSchema.safeParse({
      email: 'a@test.local',
      fullName: 'A B',
      unitId: 'unit-1',
      relationshipType: 'OWNER',
    });
    expect(result.success).toBe(true);
  });

  it('normalizes email casing', () => {
    const result = provisionResidentSchema.parse({ email: 'A@Test.Local', fullName: 'A B' });
    expect(result.email).toBe('a@test.local');
  });
});

describe('assignResidentToUnitSchema', () => {
  it('requires relationshipType', () => {
    expect(assignResidentToUnitSchema.safeParse({ membershipId: 'm1' }).success).toBe(false);
  });
});

describe('provisionGuardSchema', () => {
  it('accepts provisioning without a gate', () => {
    expect(
      provisionGuardSchema.safeParse({ email: 'g@test.local', fullName: 'Guard One' }).success,
    ).toBe(true);
  });
});

describe('activateAccountSchema', () => {
  it('rejects a short password', () => {
    expect(activateAccountSchema.safeParse({ token: 'tok', password: 'short' }).success).toBe(
      false,
    );
  });

  it('accepts a valid activation request', () => {
    expect(
      activateAccountSchema.safeParse({
        token: 'tok',
        password: 'a-real-password',
        acceptTerms: true,
      }).success,
    ).toBe(true);
  });

  it('rejects activation unless the terms are explicitly accepted', () => {
    for (const acceptTerms of [undefined, false, 'true']) {
      expect(
        activateAccountSchema.safeParse({ token: 'tok', password: 'a-real-password', acceptTerms })
          .success,
      ).toBe(false);
    }
  });
});

describe('updateNotificationPreferencesSchema (WhatsApp)', () => {
  it('requires explicit consent to enable WhatsApp', () => {
    expect(
      updateNotificationPreferencesSchema.safeParse({
        whatsappEnabled: true,
        whatsappPhone: '+50588881234',
      }).success,
    ).toBe(false);
    expect(
      updateNotificationPreferencesSchema.safeParse({
        whatsappEnabled: true,
        whatsappPhone: '+50588881234',
        whatsappConsent: true,
      }).success,
    ).toBe(true);
  });

  it('normalizes spacing in an international number and rejects local formats', () => {
    expect(
      updateNotificationPreferencesSchema.parse({ whatsappPhone: '+505 8888-1234' }).whatsappPhone,
    ).toBe('+50588881234');
    expect(
      updateNotificationPreferencesSchema.safeParse({ whatsappPhone: '8888 1234' }).success,
    ).toBe(false);
  });

  it('lets a resident opt out without re-consenting', () => {
    expect(updateNotificationPreferencesSchema.safeParse({ whatsappEnabled: false }).success).toBe(
      true,
    );
  });
});
