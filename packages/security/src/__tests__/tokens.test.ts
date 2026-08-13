import { describe, expect, it } from 'vitest';
import { generateSecureToken, hashToken, safeCompareHashes } from '../tokens.js';

describe('generateSecureToken', () => {
  it('generates tokens with sufficient length and no padding characters', () => {
    const token = generateSecureToken();

    expect(token.length).toBeGreaterThanOrEqual(40);
    expect(token).not.toMatch(/[+/=]/);
  });

  it('never generates the same token twice', () => {
    const tokens = new Set(Array.from({ length: 1000 }, () => generateSecureToken()));

    expect(tokens.size).toBe(1000);
  });
});

describe('hashToken', () => {
  it('is deterministic', () => {
    const token = generateSecureToken();

    expect(hashToken(token)).toBe(hashToken(token));
  });

  it('produces different hashes for different tokens', () => {
    const a = hashToken('token-a');
    const b = hashToken('token-b');

    expect(a).not.toBe(b);
  });

  it('never returns the raw token', () => {
    const token = 'super-secret-token';

    expect(hashToken(token)).not.toBe(token);
  });
});

describe('safeCompareHashes', () => {
  it('returns true for matching hashes', () => {
    const hash = hashToken('token');

    expect(safeCompareHashes(hash, hash)).toBe(true);
  });

  it('returns false for different hashes', () => {
    expect(safeCompareHashes(hashToken('a'), hashToken('b'))).toBe(false);
  });

  it('returns false for different-length inputs without throwing', () => {
    expect(safeCompareHashes('ab', 'abcd')).toBe(false);
  });
});
