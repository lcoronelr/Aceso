import { describe, expect, it } from 'vitest';
import { loginRequestSchema } from '../auth.js';

describe('loginRequestSchema', () => {
  it('accepts a well-formed login request', () => {
    const result = loginRequestSchema.safeParse({
      email: 'Resident@Demo.Acceso.Local',
      password: 'DevPassword123!',
    });

    expect(result.success).toBe(true);
    if (result.success) {
      // normalized for case-insensitive lookup
      expect(result.data.email).toBe('resident@demo.acceso.local');
    }
  });

  it('rejects an invalid email', () => {
    const result = loginRequestSchema.safeParse({ email: 'not-an-email', password: 'x' });

    expect(result.success).toBe(false);
  });

  it('rejects an empty password', () => {
    const result = loginRequestSchema.safeParse({ email: 'user@example.com', password: '' });

    expect(result.success).toBe(false);
  });

  it('rejects an excessively long password', () => {
    const result = loginRequestSchema.safeParse({
      email: 'user@example.com',
      password: 'a'.repeat(300),
    });

    expect(result.success).toBe(false);
  });

  it('rejects missing fields', () => {
    expect(loginRequestSchema.safeParse({}).success).toBe(false);
  });
});
