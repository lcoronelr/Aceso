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

  describe('production safety', () => {
    const validProdEnv = {
      ...validEnv,
      NODE_ENV: 'production',
      SESSION_SECRET: 'kJ8n2Qz7wX4mR9tY6pL3vB1cF5hA0sD8',
      IDENTITY_HASH_SECRET: 'zP6mK3wQ9xL2vN7tR4hY8cF1sD5bJ0gA',
      APP_URL: 'https://app.example.com',
      API_URL: 'https://api.example.com',
    };

    it('accepts a real-looking production configuration', () => {
      expect(() => loadEnv(validProdEnv as NodeJS.ProcessEnv)).not.toThrow();
    });

    it('rejects a low-entropy SESSION_SECRET in production', () => {
      expect(() =>
        loadEnv({ ...validProdEnv, SESSION_SECRET: 'a'.repeat(32) } as NodeJS.ProcessEnv),
      ).toThrow(/SESSION_SECRET/);
    });

    it('rejects a placeholder-shaped IDENTITY_HASH_SECRET in production', () => {
      expect(() =>
        loadEnv({
          ...validProdEnv,
          IDENTITY_HASH_SECRET: 'changeme-changeme-changeme-changeme',
        } as NodeJS.ProcessEnv),
      ).toThrow(/IDENTITY_HASH_SECRET/);
    });

    it('rejects an insecure http APP_URL in production', () => {
      expect(() =>
        loadEnv({ ...validProdEnv, APP_URL: 'http://app.example.com' } as NodeJS.ProcessEnv),
      ).toThrow(/APP_URL/);
    });

    it('rejects an insecure http API_URL in staging', () => {
      expect(() =>
        loadEnv({
          ...validProdEnv,
          NODE_ENV: 'staging',
          API_URL: 'http://api.example.com',
        } as NodeJS.ProcessEnv),
      ).toThrow(/API_URL/);
    });

    it('allows weak secrets and http URLs in development', () => {
      expect(() => loadEnv(validEnv as NodeJS.ProcessEnv)).not.toThrow();
    });
  });
});
