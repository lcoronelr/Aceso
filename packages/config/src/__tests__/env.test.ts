import { describe, expect, it, beforeEach } from 'vitest';
import { loadEnv, resetEnvCache } from '../env.js';

const validEnv = {
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/acceso',
  REDIS_URL: 'redis://localhost:6379',
  SESSION_SECRET: 'a'.repeat(32),
  IDENTITY_HASH_SECRET: 'b'.repeat(32),
};

describe('loadEnv', () => {
  beforeEach(() => {
    resetEnvCache();
  });

  it('parses a valid environment and applies defaults', () => {
    const env = loadEnv(validEnv as NodeJS.ProcessEnv);

    expect(env.DATABASE_URL).toBe(validEnv.DATABASE_URL);
    expect(env.REDIS_URL).toBe(validEnv.REDIS_URL);
    expect(env.NODE_ENV).toBe('development');
    expect(env.API_PORT).toBe(4000);
  });

  it('throws a descriptive error when required variables are missing', () => {
    expect(() => loadEnv({} as NodeJS.ProcessEnv)).toThrow(/DATABASE_URL/);
  });

  it('throws when DATABASE_URL is not a valid URL', () => {
    expect(() => loadEnv({ ...validEnv, DATABASE_URL: 'not-a-url' } as NodeJS.ProcessEnv)).toThrow(
      /DATABASE_URL/,
    );
  });

  it('throws when SESSION_SECRET is too short', () => {
    expect(() =>
      loadEnv({ ...validEnv, SESSION_SECRET: 'too-short' } as NodeJS.ProcessEnv),
    ).toThrow(/SESSION_SECRET/);
  });

  it('throws when IDENTITY_HASH_SECRET is too short', () => {
    expect(() =>
      loadEnv({ ...validEnv, IDENTITY_HASH_SECRET: 'too-short' } as NodeJS.ProcessEnv),
    ).toThrow(/IDENTITY_HASH_SECRET/);
  });

  it('memoizes the parsed environment until reset', () => {
    const first = loadEnv(validEnv as NodeJS.ProcessEnv);
    const second = loadEnv({} as NodeJS.ProcessEnv);

    expect(second).toBe(first);
  });
});
