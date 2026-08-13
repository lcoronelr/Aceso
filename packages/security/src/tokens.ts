import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';

/**
 * Generates a cryptographically secure, URL-safe opaque token.
 *
 * Used for invitation links and QR access-pass identifiers (Phase 4/5).
 * 32 bytes (256 bits) of entropy, base64url-encoded, is unguessable and
 * comfortably exceeds what an attacker could brute-force before expiry.
 * The raw token is only ever handed to the client once; the server stores
 * a hash (see {@link hashToken}), never the raw value.
 */
export function generateSecureToken(byteLength = 32): string {
  return randomBytes(byteLength).toString('base64url');
}

/**
 * Deterministically hashes an opaque token for storage/lookup.
 *
 * SHA-256 is appropriate here (unlike password hashing) because the input
 * already has high entropy from {@link generateSecureToken} — there is no
 * offline guessing attack to slow down, only a lookup to make possible.
 */
export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/**
 * Constant-time comparison for hashed-token lookups, to avoid leaking
 * timing information about how much of a candidate token matched.
 */
export function safeCompareHashes(a: string, b: string): boolean {
  const bufferA = Buffer.from(a, 'hex');
  const bufferB = Buffer.from(b, 'hex');

  if (bufferA.length !== bufferB.length) {
    return false;
  }

  return timingSafeEqual(bufferA, bufferB);
}
