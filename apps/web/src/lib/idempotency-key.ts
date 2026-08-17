/**
 * `crypto.randomUUID()` only exists in secure contexts (HTTPS or
 * `localhost`) - it throws `TypeError: crypto.randomUUID is not a
 * function` on a plain-HTTP LAN address, which is exactly how a phone
 * reaches this app during local testing (see docs/local-phone-testing.md).
 * The API validates this field with `@IsUUID()`, so the fallback must
 * still produce a well-formed UUID (not just "some unique string") or
 * every guard confirm-entry/exit fails with a 400 - this generates a
 * real (non-cryptographically-random, which is fine: these keys only
 * need to be practically unique per scan to dedupe a double-tap, not
 * unguessable) UUID v4 using Math.random().
 */
export function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const random = (Math.random() * 16) | 0;
    const value = char === 'x' ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
}
