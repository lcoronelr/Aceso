/**
 * `crypto.randomUUID()` only exists in secure contexts (HTTPS or
 * `localhost`) - it throws `TypeError: crypto.randomUUID is not a
 * function` on a plain-HTTP LAN address, which is exactly how a phone
 * reaches this app during local testing (see docs/local-phone-testing.md).
 * These keys only need to be practically-unique per scan to dedupe a
 * double-tap, not cryptographically unguessable, so a non-crypto fallback
 * is an acceptable trade for not hard-breaking the guard flow off HTTPS.
 */
export function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}
