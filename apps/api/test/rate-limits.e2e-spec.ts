import 'reflect-metadata';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type Redis from 'ioredis';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { REDIS_CLIENT } from '../src/redis/redis.module.js';
import { RateLimiterService } from '../src/redis/rate-limiter.service.js';
import { REFRESH_LIMITS } from '../src/auth/auth.service.js';
import { createTestApp } from './utils/test-app.js';
import { resetDatabase } from './utils/reset-database.js';
import { resetRateLimits } from './utils/reset-rate-limits.js';
import { createUser, TEST_PASSWORD } from './utils/fixtures.js';
import { extractCookie } from './utils/cookies.js';

const TRUSTED_ORIGIN = process.env.APP_URL ?? 'http://localhost:3000';

async function loginCookie(app: INestApplication, email: string): Promise<string> {
  const response = await request(app.getHttpServer())
    .post('/api/v1/auth/login')
    .send({ email, password: TEST_PASSWORD });
  expect(response.status).toBe(200);
  return extractCookie(response.headers['set-cookie'] as unknown as string[], 'refreshToken')!;
}

function refresh(app: INestApplication, cookie?: string, forwardedFor?: string) {
  const req = request(app.getHttpServer())
    .post('/api/v1/auth/refresh')
    .set('Origin', TRUSTED_ORIGIN);
  if (cookie) req.set('Cookie', `refreshToken=${cookie}`);
  if (forwardedFor) req.set('X-Forwarded-For', forwardedFor);
  return req;
}

function rotatedCookie(response: request.Response): string {
  return extractCookie(response.headers['set-cookie'] as unknown as string[], 'refreshToken')!;
}

describe('Rate limiting (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: Redis;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    redis = app.get<Redis>(REDIS_CLIENT);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
    await resetRateLimits(app);
  });

  describe('RateLimiterService', () => {
    it('always gives a counter an expiry, and resets once the window passes', async () => {
      const limiter = app.get(RateLimiterService);
      const key = 'ratelimit:test-window:203.0.113.9:-';

      expect((await limiter.consume(key, 2, 1)).allowed).toBe(true);
      expect((await limiter.consume(key, 2, 1)).allowed).toBe(true);
      const blocked = await limiter.consume(key, 2, 1);
      expect(blocked.allowed).toBe(false);
      expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(1);
      expect(await redis.ttl(key)).toBeGreaterThan(0);

      await new Promise((resolve) => setTimeout(resolve, 1_100));
      expect(await limiter.consume(key, 2, 1)).toMatchObject({ allowed: true, count: 1 });
    });

    it('repairs a counter left without an expiry by the old two-step INCR/EXPIRE', async () => {
      const limiter = app.get(RateLimiterService);
      const key = 'ratelimit:test-heal:203.0.113.9:-';
      await redis.set(key, '999');
      expect(await redis.ttl(key)).toBe(-1);

      await limiter.consume(key, 5, 60);

      const ttl = await redis.ttl(key);
      expect(ttl).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(60);
    });
  });

  describe('POST /auth/refresh', () => {
    it('lets many legitimate sessions behind one shared IP refresh well past the old 30-per-IP limit', async () => {
      const cookies: string[] = [];
      for (let i = 0; i < 12; i++) {
        const user = await createUser(prisma);
        cookies.push(await loginCookie(app, user.email));
      }

      // 12 sessions x 3 rotations = 36 refreshes, all from the same socket address.
      for (let round = 0; round < 3; round++) {
        for (let i = 0; i < cookies.length; i++) {
          const response = await refresh(app, cookies[i]);
          expect(response.status).toBe(200);
          cookies[i] = rotatedCookie(response);
        }
      }
    });

    it('does not let missing-cookie page loads from the same IP consume anyone else’s budget', async () => {
      for (let i = 0; i < REFRESH_LIMITS.invalidPerIp.limit + 5; i++) {
        expect((await refresh(app)).status).toBe(401);
      }
      const user = await createUser(prisma);
      expect((await refresh(app, await loginCookie(app, user.email))).status).toBe(200);
    });

    it('rate-limits repeated invalid tokens from one IP without locking out valid sessions there', async () => {
      const user = await createUser(prisma);
      const validCookie = await loginCookie(app, user.email);

      for (let i = 0; i < REFRESH_LIMITS.invalidPerIp.limit; i++) {
        expect((await refresh(app, `forged-${i}`)).status).toBe(401);
      }
      const limited = await refresh(app, 'forged-final');
      expect(limited.status).toBe(429);
      expect(limited.body.error.code).toBe('AUTH_RATE_LIMITED');
      expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);

      // A real session on the same IP is unaffected by the abusive traffic.
      expect((await refresh(app, validCookie)).status).toBe(200);
    });

    it('does not let a spoofed X-Forwarded-For escape the invalid-token limit when no proxy is trusted', async () => {
      for (let i = 0; i < REFRESH_LIMITS.invalidPerIp.limit; i++) {
        await refresh(app, `forged-${i}`, `198.51.100.${i}`);
      }
      expect((await refresh(app, 'forged-final', '198.51.100.250')).status).toBe(429);
    });

    it('bounds one session, keeps its token un-rotated while limited, and recovers when the window resets', async () => {
      const user = await createUser(prisma);
      let cookie = await loginCookie(app, user.email);

      for (let i = 0; i < REFRESH_LIMITS.perSession.limit; i++) {
        const response = await refresh(app, cookie);
        expect(response.status).toBe(200);
        cookie = rotatedCookie(response);
      }
      const limited = await refresh(app, cookie);
      expect(limited.status).toBe(429);
      expect(limited.headers['set-cookie']).toBeUndefined();

      // Simulate the window expiring (real expiry is covered above).
      const session = await prisma.session.findFirstOrThrow({ where: { userId: user.id } });
      await redis.del(`ratelimit:refresh-session:${session.id}`);

      const recovered = await refresh(app, cookie);
      expect(recovered.status).toBe(200);
      expect(rotatedCookie(recovered)).not.toBe(cookie);
      expect(
        (await prisma.session.findUniqueOrThrow({ where: { id: session.id } })).revokedAt,
      ).toBeNull();
    });

    it('still detects reuse of a rotated token and counts it as invalid traffic', async () => {
      const user = await createUser(prisma);
      const original = await loginCookie(app, user.email);
      const first = await refresh(app, original);
      expect(first.status).toBe(200);

      const replay = await refresh(app, original);
      expect(replay.status).toBe(401);
      expect(replay.body.error.code).toBe('AUTH_REFRESH_TOKEN_REUSE_DETECTED');
      expect((await refresh(app, rotatedCookie(first))).status).toBe(401);
    });
  });

  describe('rate-limit key strategies', () => {
    async function refreshKeys() {
      return (await redis.keys('ratelimit:refresh:*')).sort();
    }

    it('keeps one refresh IP bucket however the caller varies the email or body', async () => {
      for (let i = 0; i < 25; i++) {
        await refresh(app).send({ email: `rotate-${i}@example.com`, nonce: i, other: { x: i } });
      }

      const keys = await refreshKeys();
      expect(keys).toHaveLength(1);
      expect(keys[0]!.endsWith(':-')).toBe(true);
      expect(Number(await redis.get(keys[0]!))).toBe(25);
    });

    it('returns 429 at the coarse ceiling without consuming a valid refresh token', async () => {
      const user = await createUser(prisma);
      const cookie = await loginCookie(app, user.email);
      await refresh(app); // creates the IP bucket so its exact key is known
      const [key] = await refreshKeys();
      await redis.set(key!, String(REFRESH_LIMITS.perIp.limit), 'EX', 60);

      const limited = await refresh(app, cookie).send({ email: 'a-new-bucket@example.com' });
      expect(limited.status).toBe(429);
      expect(limited.headers['set-cookie']).toBeUndefined();

      await redis.del(key!); // the window resets
      const recovered = await refresh(app, cookie);
      expect(recovered.status).toBe(200);
    });

    it('does not let a body email mint fresh buckets on other IP-limited public routes', async () => {
      for (let i = 0; i < 12; i++) {
        await request(app.getHttpServer())
          .post('/api/v1/auth/activate')
          .send({
            token: `bogus-${i}`,
            password: 'long-enough-password',
            acceptTerms: true,
            email: `x${i}@e.test`,
          });
      }
      expect(await redis.keys('ratelimit:activate:*')).toHaveLength(1);
      const limited = await request(app.getHttpServer())
        .post('/api/v1/auth/activate')
        .send({
          token: 'bogus-final',
          password: 'long-enough-password',
          acceptTerms: true,
          email: 'fresh@e.test',
        });
      expect(limited.status).toBe(429);
    });

    it('bounds login attempts per address even when every attempt names a different account', async () => {
      let status = 0;
      for (let i = 0; i < 101 && status !== 429; i++) {
        status = (
          await request(app.getHttpServer())
            .post('/api/v1/auth/login')
            .send({ email: `spray-${i}@example.com`, password: 'wrong-password' })
        ).status;
      }
      expect(status).toBe(429);
      expect(await redis.keys('ratelimit:login-ip:*')).toHaveLength(1);
    });
  });

  describe('with TRUST_PROXY=1 (one edge proxy, e.g. Railway)', () => {
    let proxied: INestApplication;

    beforeAll(async () => {
      proxied = await createTestApp({ TRUST_PROXY: '1' });
    });

    afterAll(async () => {
      await proxied.close();
    });

    it('keys invalid-token limits by the client address the proxy reports', async () => {
      for (let i = 0; i < REFRESH_LIMITS.invalidPerIp.limit; i++) {
        await refresh(proxied, `forged-${i}`, '198.51.100.7');
      }
      expect((await refresh(proxied, 'forged-final', '198.51.100.7')).status).toBe(429);
      // A different client behind the same proxy has its own bucket.
      expect((await refresh(proxied, 'forged-other', '198.51.100.8')).status).toBe(401);
    });

    it('uses the proxy-appended (rightmost) address, so a client cannot pick its own', async () => {
      for (let i = 0; i < REFRESH_LIMITS.invalidPerIp.limit; i++) {
        await refresh(proxied, `forged-${i}`, `10.9.9.${i}, 198.51.100.20`);
      }
      expect((await refresh(proxied, 'forged-final', '10.9.9.200, 198.51.100.20')).status).toBe(
        429,
      );
    });
  });

  describe('with CLIENT_IP_HEADER=x-real-ip (Railway documents X-Real-IP)', () => {
    let edge: INestApplication;

    beforeAll(async () => {
      edge = await createTestApp({ CLIENT_IP_HEADER: 'x-real-ip' });
    });

    afterAll(async () => {
      await edge.close();
    });

    function refreshVia(realIp: string, cookie: string) {
      return request(edge.getHttpServer())
        .post('/api/v1/auth/refresh')
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', `refreshToken=${cookie}`)
        .set('X-Real-IP', realIp);
    }

    it('keys limits by the edge-reported client address', async () => {
      for (let i = 0; i < REFRESH_LIMITS.invalidPerIp.limit; i++) {
        await refreshVia('203.0.113.50', `forged-${i}`);
      }
      expect((await refreshVia('203.0.113.50', 'forged-final')).status).toBe(429);
      expect((await refreshVia('203.0.113.51', 'forged-other')).status).toBe(401);
    });

    it('ignores a value that is not an IP address instead of using it as a bucket key', async () => {
      for (let i = 0; i < REFRESH_LIMITS.invalidPerIp.limit; i++) {
        await refreshVia(`not-an-ip-${i}`, `forged-${i}`);
      }
      // All fell back to the same socket address, so the shared bucket is exhausted.
      expect((await refreshVia('still-not-an-ip', 'forged-final')).status).toBe(429);
    });
  });
});
