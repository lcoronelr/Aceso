import { defineConfig } from 'vitest/config';

/**
 * Integration tests require a real Postgres + Redis, provided by
 * docker-compose locally or the ci.yml service containers in CI — they
 * exercise the actual NestJS module graph, not mocks.
 *
 * They must run against a DEDICATED test database, never DATABASE_URL —
 * resetDatabase() truncates every table before each test, so pointing
 * this at a developer's normal local database would silently destroy
 * real dev data. TEST_DATABASE_URL is required and is refused if it's
 * identical to DATABASE_URL; there is no fallback. See README.md "Local
 * Development" and docs/architecture.md for setup.
 */
const testDatabaseUrl = process.env.TEST_DATABASE_URL;

if (!testDatabaseUrl) {
  throw new Error(
    'TEST_DATABASE_URL is not set. Integration tests reset the entire database before ' +
      'every test and must never run against your normal DATABASE_URL. Set ' +
      'TEST_DATABASE_URL to a separate database (see .env.example) before running ' +
      'pnpm test:integration.',
  );
}

if (testDatabaseUrl === process.env.DATABASE_URL) {
  throw new Error(
    'TEST_DATABASE_URL must not be the same as DATABASE_URL — integration tests wipe ' +
      'every table in the database they run against.',
  );
}

/**
 * resetRateLimits() deletes every `ratelimit:*` key between tests, so the
 * suite must never share a Redis keyspace with a running dev server.
 * TEST_REDIS_URL if set, otherwise logical database 15 of REDIS_URL.
 */
function testRedisUrl(): string {
  if (process.env.TEST_REDIS_URL) return process.env.TEST_REDIS_URL;
  const url = new URL(process.env.REDIS_URL ?? 'redis://localhost:6379');
  url.pathname = '/15';
  return url.toString();
}

const redisUrl = testRedisUrl();

if (redisUrl === process.env.REDIS_URL) {
  throw new Error(
    'TEST_REDIS_URL must not be the same as REDIS_URL — integration tests delete rate-limit ' +
      'keys between tests.',
  );
}

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.e2e-spec.ts'],
    setupFiles: ['test/utils/isolate-rate-limits.ts'],
    hookTimeout: 20_000,
    testTimeout: 20_000,
    // All specs share one real database via beforeEach(resetDatabase).
    // Running spec files concurrently would let one file's reset wipe
    // rows another file is mid-test with, so they must run sequentially.
    fileParallelism: false,
    // Overrides DATABASE_URL for the test process only, so PrismaService
    // (which reads env("DATABASE_URL") from schema.prisma's datasource
    // block) connects to the test database rather than whatever
    // DATABASE_URL happens to be set to in the developer's shell.
    env: {
      DATABASE_URL: testDatabaseUrl,
      REDIS_URL: redisUrl,
    },
  },
});
