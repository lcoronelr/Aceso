import 'reflect-metadata';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { createTestApp } from './utils/test-app.js';
import { resetDatabase } from './utils/reset-database.js';
import { createUser, TEST_PASSWORD } from './utils/fixtures.js';
import { extractCookie } from './utils/cookies.js';

const TRUSTED_ORIGIN = process.env.APP_URL ?? 'http://localhost:3000';

describe('Auth flows (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
  });

  async function login(email: string, password: string) {
    return request(app.getHttpServer()).post('/api/v1/auth/login').send({ email, password });
  }

  describe('POST /auth/login', () => {
    it('succeeds with valid credentials and sets an HttpOnly refresh cookie', async () => {
      const user = await createUser(prisma);

      const response = await login(user.email, TEST_PASSWORD);

      expect(response.status).toBe(200);
      expect(response.body.accessToken).toEqual(expect.any(String));
      expect(response.body.user.email).toBe(user.email);
      expect(response.body.user.id).toBe(user.id);

      const setCookie = response.headers['set-cookie'] as unknown as string[];
      const refreshCookie = setCookie.find((c) => c.startsWith('refreshToken='));
      expect(refreshCookie).toBeDefined();
      expect(refreshCookie).toMatch(/HttpOnly/i);
      expect(refreshCookie).toMatch(/SameSite=Strict/i);
    });

    it('rejects an incorrect password without revealing which part was wrong', async () => {
      const user = await createUser(prisma);

      const response = await login(user.email, 'wrong-password');

      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('AUTH_INVALID_CREDENTIALS');
    });

    it('rejects an unknown email with the same error shape as a wrong password', async () => {
      const response = await login('nobody@test.acceso.local', 'whatever-password');

      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('AUTH_INVALID_CREDENTIALS');
      expect(response.body.error.message).toBe('Invalid email or password.');
    });

    it('rejects a disabled user even with the correct password', async () => {
      const user = await createUser(prisma, { status: 'DISABLED' });

      const response = await login(user.email, TEST_PASSWORD);

      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('AUTH_ACCOUNT_DISABLED');
    });

    it('rejects a malformed request body before touching the database', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: 'not-an-email' });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('GET /auth/me', () => {
    it('rejects an unauthenticated request', async () => {
      const response = await request(app.getHttpServer()).get('/api/v1/auth/me');

      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('AUTH_UNAUTHENTICATED');
    });

    it('rejects a request with a garbage bearer token', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', 'Bearer not-a-real-token');

      expect(response.status).toBe(401);
    });

    it('returns the authenticated user for a valid access token', async () => {
      const user = await createUser(prisma);
      const loginResponse = await login(user.email, TEST_PASSWORD);

      const response = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${loginResponse.body.accessToken}`);

      expect(response.status).toBe(200);
      expect(response.body.id).toBe(user.id);
      expect(response.body.email).toBe(user.email);
      expect(response.body.memberships).toEqual([]);
    });
  });

  describe('POST /auth/refresh', () => {
    it('rejects a refresh request without a trusted Origin (CSRF defense)', async () => {
      const user = await createUser(prisma);
      const loginResponse = await login(user.email, TEST_PASSWORD);
      const refreshCookie = extractCookie(
        loginResponse.headers['set-cookie'] as unknown as string[],
        'refreshToken',
      );

      const response = await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .set('Cookie', `refreshToken=${refreshCookie}`)
        .set('Origin', 'https://evil.example');

      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('AUTH_ORIGIN_MISMATCH');
    });

    it('rejects a refresh request with no cookie at all', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .set('Origin', TRUSTED_ORIGIN);

      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('AUTH_REFRESH_TOKEN_INVALID');
    });

    it('succeeds and rotates the refresh token', async () => {
      const user = await createUser(prisma);
      const loginResponse = await login(user.email, TEST_PASSWORD);
      const originalRefreshToken = extractCookie(
        loginResponse.headers['set-cookie'] as unknown as string[],
        'refreshToken',
      );

      const response = await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .set('Cookie', `refreshToken=${originalRefreshToken}`)
        .set('Origin', TRUSTED_ORIGIN);

      expect(response.status).toBe(200);
      expect(response.body.accessToken).toEqual(expect.any(String));

      // The refresh token itself is the security-critical thing that must
      // rotate. (The access token JWT can legitimately be byte-identical
      // to the previous one if issued within the same second — it carries
      // no per-token nonce, only {sub, sid, iat, exp}.)
      const newRefreshToken = extractCookie(
        response.headers['set-cookie'] as unknown as string[],
        'refreshToken',
      );
      expect(newRefreshToken).toBeDefined();
      expect(newRefreshToken).not.toBe(originalRefreshToken);
    });

    it('rejects reuse of an already-rotated refresh token and revokes the session', async () => {
      const user = await createUser(prisma);
      const loginResponse = await login(user.email, TEST_PASSWORD);
      const originalRefreshToken = extractCookie(
        loginResponse.headers['set-cookie'] as unknown as string[],
        'refreshToken',
      );

      // First refresh: legitimate, rotates the token.
      const firstRefresh = await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .set('Cookie', `refreshToken=${originalRefreshToken}`)
        .set('Origin', TRUSTED_ORIGIN);
      expect(firstRefresh.status).toBe(200);
      const rotatedRefreshToken = extractCookie(
        firstRefresh.headers['set-cookie'] as unknown as string[],
        'refreshToken',
      );

      // Replay the ORIGINAL (already-rotated-away) token — this is theft/replay.
      const replay = await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .set('Cookie', `refreshToken=${originalRefreshToken}`)
        .set('Origin', TRUSTED_ORIGIN);

      expect(replay.status).toBe(401);
      expect(replay.body.error.code).toBe('AUTH_REFRESH_TOKEN_REUSE_DETECTED');

      // The whole session — including the token issued by the legitimate
      // first refresh — must now be dead too.
      const afterReuse = await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .set('Cookie', `refreshToken=${rotatedRefreshToken}`)
        .set('Origin', TRUSTED_ORIGIN);
      expect(afterReuse.status).toBe(401);
    });
  });

  describe('POST /auth/logout', () => {
    it('revokes the current session so its access token can no longer reach protected routes', async () => {
      const user = await createUser(prisma);
      const loginResponse = await login(user.email, TEST_PASSWORD);
      const accessToken = loginResponse.body.accessToken as string;

      const meBeforeLogout = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${accessToken}`);
      expect(meBeforeLogout.status).toBe(200);

      const logoutResponse = await request(app.getHttpServer())
        .post('/api/v1/auth/logout')
        .set('Authorization', `Bearer ${accessToken}`);
      expect(logoutResponse.status).toBe(204);

      // Same still-unexpired JWT, but the session behind it is revoked —
      // proves revocation is real-time, not just "wait for JWT expiry".
      const meAfterLogout = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${accessToken}`);
      expect(meAfterLogout.status).toBe(401);
      expect(meAfterLogout.body.error.code).toBe('AUTH_SESSION_REVOKED');
    });

    it('invalidates the refresh token for the logged-out session', async () => {
      const user = await createUser(prisma);
      const loginResponse = await login(user.email, TEST_PASSWORD);
      const refreshToken = extractCookie(
        loginResponse.headers['set-cookie'] as unknown as string[],
        'refreshToken',
      );

      await request(app.getHttpServer())
        .post('/api/v1/auth/logout')
        .set('Authorization', `Bearer ${loginResponse.body.accessToken}`);

      const refreshAfterLogout = await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .set('Cookie', `refreshToken=${refreshToken}`)
        .set('Origin', TRUSTED_ORIGIN);

      expect(refreshAfterLogout.status).toBe(401);
    });

    it('rejects logout without authentication', async () => {
      const response = await request(app.getHttpServer()).post('/api/v1/auth/logout');

      expect(response.status).toBe(401);
    });
  });

  describe('POST /auth/logout-all', () => {
    it('revokes every session for the user, not just the current one', async () => {
      const user = await createUser(prisma);
      const sessionA = await login(user.email, TEST_PASSWORD);
      const sessionB = await login(user.email, TEST_PASSWORD);

      const logoutAll = await request(app.getHttpServer())
        .post('/api/v1/auth/logout-all')
        .set('Authorization', `Bearer ${sessionA.body.accessToken}`);
      expect(logoutAll.status).toBe(204);

      const meWithSessionA = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${sessionA.body.accessToken}`);
      const meWithSessionB = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${sessionB.body.accessToken}`);

      expect(meWithSessionA.status).toBe(401);
      expect(meWithSessionB.status).toBe(401);
    });
  });

  describe('rate limiting', () => {
    it('rate-limits repeated login attempts', async () => {
      const user = await createUser(prisma);

      const attempts = await Promise.all(
        Array.from({ length: 15 }, () => login(user.email, 'wrong-password')),
      );

      expect(attempts.some((response) => response.status === 429)).toBe(true);
    });
  });
});
