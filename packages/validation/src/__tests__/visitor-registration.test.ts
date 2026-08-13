import { describe, expect, it } from 'vitest';
import { registerVisitorSchema, revokeAccessPassSchema } from '../visitor-registration.js';

describe('registerVisitorSchema', () => {
  it('accepts a minimal valid registration (no document)', () => {
    const result = registerVisitorSchema.safeParse({
      fullName: 'Juan Perez',
      consentAccepted: true,
    });
    expect(result.success).toBe(true);
  });

  it('accepts a full registration with document, dob, phone, plate', () => {
    const result = registerVisitorSchema.safeParse({
      fullName: 'Juan Perez',
      documentType: 'CEDULA',
      documentNumber: '001-010190-0001A',
      dateOfBirth: '1990-01-01',
      phone: '+50588887777',
      vehiclePlate: 'm-1234',
      consentAccepted: true,
    });
    expect(result.success).toBe(true);
  });

  it('rejects consentAccepted: false', () => {
    const result = registerVisitorSchema.safeParse({
      fullName: 'Juan Perez',
      consentAccepted: false,
    });
    expect(result.success).toBe(false);
  });

  it('rejects a missing consentAccepted field', () => {
    const result = registerVisitorSchema.safeParse({ fullName: 'Juan Perez' });
    expect(result.success).toBe(false);
  });

  it('rejects a document number without a document type', () => {
    const result = registerVisitorSchema.safeParse({
      fullName: 'Juan Perez',
      documentNumber: '001-010190-0001A',
      consentAccepted: true,
    });
    expect(result.success).toBe(false);
  });

  it('rejects a malformed date of birth', () => {
    const result = registerVisitorSchema.safeParse({
      fullName: 'Juan Perez',
      dateOfBirth: '01/01/1990',
      consentAccepted: true,
    });
    expect(result.success).toBe(false);
  });

  it('uppercases the vehicle plate', () => {
    const result = registerVisitorSchema.parse({
      fullName: 'Juan Perez',
      vehiclePlate: 'm-1234',
      consentAccepted: true,
    });
    expect(result.vehiclePlate).toBe('M-1234');
  });

  it('rejects an empty full name', () => {
    const result = registerVisitorSchema.safeParse({ fullName: '', consentAccepted: true });
    expect(result.success).toBe(false);
  });
});

describe('revokeAccessPassSchema', () => {
  it('accepts no reason', () => {
    expect(revokeAccessPassSchema.safeParse({}).success).toBe(true);
  });

  it('accepts a reason', () => {
    expect(revokeAccessPassSchema.safeParse({ reason: 'Visit cancelled' }).success).toBe(true);
  });

  it('rejects an empty-string reason', () => {
    expect(revokeAccessPassSchema.safeParse({ reason: '' }).success).toBe(false);
  });
});
