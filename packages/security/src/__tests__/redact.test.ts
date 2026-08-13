import { describe, expect, it } from 'vitest';
import { redactSensitiveData } from '../redact.js';

describe('redactSensitiveData', () => {
  it('redacts top-level sensitive keys', () => {
    const result = redactSensitiveData({
      email: 'user@example.com',
      password: 'hunter2',
      accessToken: 'eyJ...',
      refreshToken: 'raw-token-value',
    }) as Record<string, unknown>;

    expect(result.email).toBe('user@example.com');
    expect(result.password).toBe('[REDACTED]');
    expect(result.accessToken).toBe('[REDACTED]');
    expect(result.refreshToken).toBe('[REDACTED]');
  });

  it('redacts nested sensitive keys', () => {
    const result = redactSensitiveData({
      user: { id: '1', passwordHash: '$argon2id$...' },
    }) as { user: Record<string, unknown> };

    expect(result.user.id).toBe('1');
    expect(result.user.passwordHash).toBe('[REDACTED]');
  });

  it('redacts sensitive keys inside arrays', () => {
    const result = redactSensitiveData([{ secret: 'shh' }, { safe: 'ok' }]) as Record<
      string,
      unknown
    >[];

    expect(result[0]?.secret).toBe('[REDACTED]');
    expect(result[1]?.safe).toBe('ok');
  });

  it('leaves non-sensitive primitives untouched', () => {
    expect(redactSensitiveData('plain string')).toBe('plain string');
    expect(redactSensitiveData(42)).toBe(42);
    expect(redactSensitiveData(null)).toBe(null);
  });
});
