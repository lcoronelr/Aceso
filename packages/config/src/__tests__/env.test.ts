import { createHash } from 'node:crypto';
import { describe, expect, it, beforeEach } from 'vitest';
import { loadEnv, parseTrustProxy, resetEnvCache } from '../env.js';

/**
 * Derives a fixture value that reads as high-entropy (so it exercises
 * the "not a placeholder" production-safety check the same way a real
 * `openssl rand -base64 32` secret would) without ever appearing in
 * source as a literal secret-shaped string — a bare hardcoded string
 * here previously tripped gitleaks' generic high-entropy-secret
 * detector as a false positive, since it can't tell "test fixture" from
 * "someone pasted a real credential." Computing it from an obviously
 * fake, human-readable seed keeps the intent visible in source while
 * giving secret scanners nothing literal to flag.
 */
function fakeSecret(seed: string): string {
  return createHash('sha256').update(seed).digest('base64url').slice(0, 32);
}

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
      EMAIL_PROVIDER: 'resend',
      EMAIL_FROM: 'Acceso <invites@example.com>',
      RESEND_API_KEY: 'test-fixture-resend-key',
      SESSION_SECRET: fakeSecret('test-fixture-session-secret'),
      IDENTITY_HASH_SECRET: fakeSecret('test-fixture-identity-hash-secret'),
      APP_URL: 'https://app.example.com',
      API_URL: 'https://api.example.com',
    };

    it('rejects development email and missing credentials in production', () => {
      expect(() => loadEnv({ ...validProdEnv, EMAIL_PROVIDER: 'dev' })).toThrow(/EMAIL_PROVIDER/);
      resetEnvCache();
      expect(() => loadEnv({ ...validProdEnv, RESEND_API_KEY: '' })).toThrow(/RESEND_API_KEY/);
      resetEnvCache();
      expect(() => loadEnv({ ...validProdEnv, EMAIL_FROM: 'invalid' })).toThrow(/EMAIL_FROM/);
    });

    it('allows provider-free production delivery only with an absolute private outbox path', () => {
      expect(() =>
        loadEnv({
          ...validProdEnv,
          EMAIL_PROVIDER: 'manual',
          RESEND_API_KEY: undefined,
          EMAIL_FROM: undefined,
          EMAIL_OUTBOX_DIR: '/private/acceso-mail',
        }),
      ).not.toThrow();
      resetEnvCache();
      expect(() =>
        loadEnv({ ...validProdEnv, EMAIL_PROVIDER: 'manual', EMAIL_OUTBOX_DIR: 'public/mail' }),
      ).toThrow(/EMAIL_OUTBOX_DIR/);
      resetEnvCache();
      expect(() =>
        loadEnv({ ...validProdEnv, EMAIL_PROVIDER: 'manual', EMAIL_OUTBOX_DIR: undefined }),
      ).toThrow(/EMAIL_OUTBOX_DIR/);
    });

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

describe('parseTrustProxy', () => {
  beforeEach(() => {
    resetEnvCache();
  });

  it('trusts no proxy when unset or explicitly disabled', () => {
    expect(parseTrustProxy(undefined)).toBe(false);
    expect(parseTrustProxy('')).toBe(false);
    expect(parseTrustProxy('false')).toBe(false);
    expect(parseTrustProxy('0')).toBe(false);
  });

  it('accepts a hop count and address/CIDR/preset lists', () => {
    expect(parseTrustProxy('1')).toBe(1);
    expect(parseTrustProxy('loopback, 10.0.0.0/8, fd00::/8')).toEqual([
      'loopback',
      '10.0.0.0/8',
      'fd00::/8',
    ]);
  });

  it('rejects trusting every hop, which lets clients choose their own IP', () => {
    expect(() => parseTrustProxy('true')).toThrow(/hop count/);
    expect(() => parseTrustProxy('*')).toThrow(/hop count/);
  });

  it('rejects malformed entries at boot via loadEnv', () => {
    expect(() =>
      loadEnv({ ...validEnv, TRUST_PROXY: 'my-proxy.internal' } as NodeJS.ProcessEnv),
    ).toThrow(/TRUST_PROXY/);
    resetEnvCache();
    expect(() => loadEnv({ ...validEnv, TRUST_PROXY: 'true' } as NodeJS.ProcessEnv)).toThrow(
      /TRUST_PROXY/,
    );
  });
});

describe('CLIENT_IP_HEADER', () => {
  beforeEach(() => {
    resetEnvCache();
  });

  it('treats an empty value (as copied from .env.example) as unset', () => {
    expect(
      loadEnv({ ...validEnv, CLIENT_IP_HEADER: '' } as NodeJS.ProcessEnv).CLIENT_IP_HEADER,
    ).toBe(undefined);
  });

  it('normalizes a header name and rejects anything else', () => {
    expect(
      loadEnv({ ...validEnv, CLIENT_IP_HEADER: ' X-Real-IP ' } as NodeJS.ProcessEnv)
        .CLIENT_IP_HEADER,
    ).toBe('x-real-ip');
    resetEnvCache();
    expect(() =>
      loadEnv({ ...validEnv, CLIENT_IP_HEADER: 'x-real-ip, x-forwarded-for' } as NodeJS.ProcessEnv),
    ).toThrow(/CLIENT_IP_HEADER/);
  });
});

describe('WhatsApp configuration', () => {
  beforeEach(() => {
    resetEnvCache();
  });

  it('is disabled when unset or empty', () => {
    expect(
      loadEnv({ ...validEnv, WHATSAPP_PROVIDER: '' } as NodeJS.ProcessEnv).WHATSAPP_PROVIDER,
    ).toBe(undefined);
  });

  it('requires credentials, template, and an explicit API version for the Meta provider', () => {
    expect(() => loadEnv({ ...validEnv, WHATSAPP_PROVIDER: 'meta' } as NodeJS.ProcessEnv)).toThrow(
      /WHATSAPP_ACCESS_TOKEN[\s\S]*WHATSAPP_PHONE_NUMBER_ID[\s\S]*WHATSAPP_TEMPLATE_VISITOR_ENTERED[\s\S]*WHATSAPP_API_VERSION/,
    );
  });

  it('accepts a complete Meta configuration', () => {
    const env = loadEnv({
      ...validEnv,
      WHATSAPP_PROVIDER: 'meta',
      WHATSAPP_ACCESS_TOKEN: fakeSecret('whatsapp-token-fixture'),
      WHATSAPP_PHONE_NUMBER_ID: '123456789012345',
      WHATSAPP_API_VERSION: 'v23.0',
      WHATSAPP_TEMPLATE_VISITOR_ENTERED: 'llegada_visita',
    } as NodeJS.ProcessEnv);
    expect(env.WHATSAPP_TEMPLATE_LANGUAGE).toBe('es');
  });

  it('rejects a phone number where the phone number ID belongs', () => {
    expect(() =>
      loadEnv({
        ...validEnv,
        WHATSAPP_PROVIDER: 'meta',
        WHATSAPP_ACCESS_TOKEN: fakeSecret('whatsapp-token-fixture'),
        WHATSAPP_PHONE_NUMBER_ID: '+505 8888 0000',
        WHATSAPP_API_VERSION: 'v23.0',
        WHATSAPP_TEMPLATE_VISITOR_ENTERED: 'llegada_visita',
      } as NodeJS.ProcessEnv),
    ).toThrow(/numeric phone number ID/);
  });
});
