import { afterAll, beforeEach } from 'vitest';
import Redis from 'ioredis';

/**
 * Integration-test setup file: every test starts with no rate-limit
 * counters, so limits shared by a whole file (per-IP ceilings, since every
 * request comes from the same test-runner address) cannot leak between
 * tests. REDIS_URL here is the isolated test keyspace
 * (vitest.integration.config.mts), never the dev Redis.
 */
const redis = new Redis(process.env.REDIS_URL!, { maxRetriesPerRequest: 2 });

beforeEach(async () => {
  const keys = await redis.keys('ratelimit:*');
  if (keys.length > 0) await redis.del(...keys);
});

afterAll(async () => {
  await redis.quit();
});
