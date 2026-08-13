import { defineConfig } from 'vitest/config';

/**
 * Integration tests require a real Postgres + Redis, provided by
 * docker-compose locally or the ci.yml service containers in CI — they
 * exercise the actual NestJS module graph, not mocks.
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.e2e-spec.ts'],
    hookTimeout: 20_000,
    testTimeout: 20_000,
  },
});
