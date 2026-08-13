import { describe, expect, it } from 'vitest';
import { getDummyPasswordHash, hashPassword, verifyPassword } from '../password.js';

describe('hashPassword / verifyPassword', () => {
  it('produces an argon2id hash', async () => {
    const hash = await hashPassword('correct horse battery staple');

    expect(hash).toMatch(/^\$argon2id\$/);
  });

  it('verifies the correct password', async () => {
    const hash = await hashPassword('correct horse battery staple');

    expect(await verifyPassword(hash, 'correct horse battery staple')).toBe(true);
  });

  it('rejects an incorrect password', async () => {
    const hash = await hashPassword('correct horse battery staple');

    expect(await verifyPassword(hash, 'wrong password')).toBe(false);
  });

  it('never returns the plaintext password in the hash', async () => {
    const plaintext = 'super-secret-plaintext';
    const hash = await hashPassword(plaintext);

    expect(hash).not.toContain(plaintext);
  });

  it('produces different hashes for the same password (random salt)', async () => {
    const a = await hashPassword('same-password');
    const b = await hashPassword('same-password');

    expect(a).not.toBe(b);
  });
});

describe('getDummyPasswordHash', () => {
  it('returns a stable, verifiable argon2id hash for timing-safety use', async () => {
    const first = await getDummyPasswordHash();
    const second = await getDummyPasswordHash();

    expect(first).toBe(second);
    expect(first).toMatch(/^\$argon2id\$/);
  });
});
