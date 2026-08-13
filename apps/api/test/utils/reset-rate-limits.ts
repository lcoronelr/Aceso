import type { INestApplication } from '@nestjs/common';
import type Redis from 'ioredis';
import { REDIS_CLIENT } from '../../src/redis/redis.module.js';

/**
 * Clears every `ratelimit:*` key. Needed specifically for public,
 * unauthenticated endpoints (visitor registration, access-pass resolve)
 * whose rate-limit key is IP + route scope only — by design, per
 * docs/security.md, there is no per-caller identity to key by before a
 * token is validated. That means, unlike authenticated endpoints (keyed
 * by userId, so every test's freshly-created user gets its own bucket),
 * many `it()` blocks in the same file share one Redis bucket and would
 * otherwise spuriously exhaust it. Existing suites (login, invitation
 * creation) don't need this: they key by a per-test-unique email or
 * userId, never bare IP.
 */
export async function resetRateLimits(app: INestApplication): Promise<void> {
  const redis = app.get<Redis>(REDIS_CLIENT);
  const keys = await redis.keys('ratelimit:*');
  if (keys.length > 0) {
    await redis.del(...keys);
  }
}
