import { describe, expect, it } from 'vitest';
import { hashIdentityLookup } from '../identity.js';

const SECRET = 'test-identity-hash-secret-at-least-32-chars-long';

describe('hashIdentityLookup', () => {
  it('is deterministic for the same secret and value', () => {
    const a = hashIdentityLookup(SECRET, 'org-1:CEDULA:0011122223333');
    const b = hashIdentityLookup(SECRET, 'org-1:CEDULA:0011122223333');
    expect(a).toBe(b);
  });

  it('produces a 64-character hex digest (SHA-256)', () => {
    const hash = hashIdentityLookup(SECRET, 'org-1:CEDULA:0011122223333');
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('differs when the secret differs', () => {
    const a = hashIdentityLookup(SECRET, 'org-1:CEDULA:0011122223333');
    const b = hashIdentityLookup(
      'a-completely-different-secret-value-here',
      'org-1:CEDULA:0011122223333',
    );
    expect(a).not.toBe(b);
  });

  it('differs when the organization scope in the value differs (cross-tenant isolation)', () => {
    const a = hashIdentityLookup(SECRET, 'org-1:CEDULA:0011122223333');
    const b = hashIdentityLookup(SECRET, 'org-2:CEDULA:0011122223333');
    expect(a).not.toBe(b);
  });

  it('differs when the document number differs', () => {
    const a = hashIdentityLookup(SECRET, 'org-1:CEDULA:0011122223333');
    const b = hashIdentityLookup(SECRET, 'org-1:CEDULA:0011122229999');
    expect(a).not.toBe(b);
  });
});
