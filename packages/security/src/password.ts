import { randomUUID } from 'node:crypto';
import { hash, verify, argon2id, type HashOptions } from 'argon2';

/**
 * argon2id is the OWASP-recommended variant (resistant to both GPU-cracking
 * and side-channel attacks, unlike argon2i/argon2d alone). Parameters follow
 * OWASP's current baseline recommendation for interactive login.
 */
const HASH_OPTIONS: HashOptions = {
  type: argon2id,
  memoryCost: 19456, // 19 MiB
  timeCost: 2,
  parallelism: 1,
};

export async function hashPassword(plaintext: string): Promise<string> {
  return hash(plaintext, HASH_OPTIONS);
}

export async function verifyPassword(passwordHash: string, plaintext: string): Promise<boolean> {
  return verify(passwordHash, plaintext);
}

/**
 * A hash of a value nobody will ever type, generated once per process.
 *
 * Used to run a real argon2.verify() call even when no matching user
 * exists, so a login attempt against an unknown email takes roughly the
 * same time as one against a known email — otherwise response timing
 * would let an attacker enumerate valid accounts.
 */
let dummyHash: Promise<string> | undefined;

export function getDummyPasswordHash(): Promise<string> {
  if (!dummyHash) {
    dummyHash = hashPassword(`dummy-${randomUUID()}`);
  }
  return dummyHash;
}
