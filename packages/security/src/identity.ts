import { createHmac } from 'node:crypto';

/**
 * Deterministic, keyed lookup hash for low-entropy identity values (e.g.
 * a cédula/passport number) — used only to safely recognize "is this the
 * same visitor's document as one we've already seen in this
 * organization," never to store or recover the document number itself.
 *
 * A plain unsalted SHA-256 (as used for {@link hashToken} on
 * high-entropy CSPRNG tokens) is inappropriate here: a document number
 * has low entropy, so an attacker with database access could brute-force
 * every plausible cédula and compare it against unsalted hashes. Keying
 * the hash with a server-only secret (`IDENTITY_HASH_SECRET`) turns that
 * into an infeasible attack, since the secret isn't derivable from the
 * hash or from any plausible document value.
 *
 * The caller is expected to fold tenant scope into `value` (e.g.
 * `${organizationId}:${documentType}:${normalizedNumber}`) so the same
 * physical document presented in two different organizations produces
 * two different, non-comparable hashes — defense in depth beyond the
 * `organizationId` column already scoping every query, per docs/security.md
 * "Resident invitations" / tenant isolation.
 */
export function hashIdentityLookup(secret: string, value: string): string {
  return createHmac('sha256', secret).update(value, 'utf8').digest('hex');
}
