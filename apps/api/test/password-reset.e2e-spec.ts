import 'reflect-metadata';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { hashToken } from '@acceso/security';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { DevEmailNotificationProvider } from '../src/notifications/providers/dev-email-notification.provider.js';
import { PASSWORD_RESET_LIMITS, PasswordResetService } from '../src/auth/password-reset.service.js';
import { createTestApp } from './utils/test-app.js';
import { resetDatabase } from './utils/reset-database.js';
import { resetRateLimits } from './utils/reset-rate-limits.js';
import { createUser, TEST_PASSWORD } from './utils/fixtures.js';
import { extractCookie } from './utils/cookies.js';

const TRUSTED_ORIGIN = process.env.APP_URL ?? 'http://localhost:3000';
const NEW_PASSWORD = 'A-brand-new-password-9';

describe('Password recovery (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let email: DevEmailNotificationProvider;
  let resets: PasswordResetService;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    email = app.get(DevEmailNotificationProvider);
    resets = app.get(PasswordResetService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
    await resetRateLimits(app);
    email.reset();
  });

  const http = () => request(app.getHttpServer());

  async function requestReset(address: string) {
    const response = await http()
      .post('/api/v1/auth/password-reset/request')
      .send({ email: address });
    await resets.drain();
    return response;
  }

  function sentResetTokens(): string[] {
    return email
      .getCaptured()
      .filter((message) => message.templateKey === 'password_reset')
      .map((message) => new URL(String(message.payload.resetUrl)).searchParams.get('token')!);
  }

  async function login(address: string, password: string) {
    return http().post('/api/v1/auth/login').send({ email: address, password });
  }

  describe('request', () => {
    it('emails a single-use link on APP_URL and stores only its hash', async () => {
      const user = await createUser(prisma);

      const response = await requestReset(user.email);

      expect(response.status).toBe(204);
      const [message] = email.getCaptured();
      expect(message).toMatchObject({ to: user.email, templateKey: 'password_reset' });
      const url = new URL(String(message!.payload.resetUrl));
      expect(`${url.origin}${url.pathname}`).toBe(
        `${new URL(TRUSTED_ORIGIN).origin}/reset-password`,
      );
      const raw = url.searchParams.get('token')!;
      const stored = await prisma.passwordResetToken.findFirstOrThrow({
        where: { userId: user.id },
      });
      expect(stored.tokenHash).toBe(hashToken(raw));
      expect(stored.tokenHash).not.toContain(raw);
      expect(stored.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(30 * 60 * 1000);
    });

    it('answers identically for unknown, disabled, and not-yet-activated accounts, sending nothing', async () => {
      const known = await createUser(prisma);
      const disabled = await createUser(prisma, { status: 'DISABLED' });
      const pending = await createUser(prisma);
      await prisma.user.update({ where: { id: pending.id }, data: { passwordHash: null } });

      const knownResponse = await requestReset(known.email);
      email.reset();
      for (const address of ['nobody@test.acceso.local', disabled.email, pending.email]) {
        const response = await requestReset(address);
        expect(response.status).toBe(knownResponse.status);
        expect(response.body).toEqual(knownResponse.body);
      }

      expect(email.getCaptured()).toHaveLength(0);
      expect(await prisma.passwordResetToken.count({ where: { userId: { not: known.id } } })).toBe(
        0,
      );
    });

    it('records the request in the audit log without the email address or token', async () => {
      const user = await createUser(prisma);
      await requestReset(user.email);

      const event = await prisma.auditEvent.findFirstOrThrow({
        where: { action: 'PASSWORD_RESET_REQUESTED' },
      });
      expect(event.actorId).toBe(user.id);
      const serialized = JSON.stringify(event);
      expect(serialized).not.toContain(user.email);
      expect(serialized).not.toContain(sentResetTokens()[0]!);
    });

    it('invalidates the previous link when a new one is requested', async () => {
      const user = await createUser(prisma);
      await requestReset(user.email);
      await requestReset(user.email);
      const [first, second] = sentResetTokens();

      const stale = await http().post('/api/v1/auth/password-reset/inspect').send({ token: first });
      expect(stale.status).toBe(400);
      const fresh = await http()
        .post('/api/v1/auth/password-reset/inspect')
        .send({ token: second });
      expect(fresh.status).toBe(200);
      expect(fresh.body).toEqual({ email: user.email });
    });

    it('caps emails per account without changing the response, so it cannot flood an inbox', async () => {
      const user = await createUser(prisma);
      for (let i = 0; i < PASSWORD_RESET_LIMITS.emailsPerAccount.limit + 1; i++) {
        expect((await requestReset(user.email)).status).toBe(204);
      }
      expect(sentResetTokens()).toHaveLength(PASSWORD_RESET_LIMITS.emailsPerAccount.limit);
    });

    it('rate-limits one IP spraying many addresses, regardless of whether they exist', async () => {
      for (let i = 0; i < PASSWORD_RESET_LIMITS.requestsPerIp.limit; i++) {
        expect((await requestReset(`spray-${i}@test.acceso.local`)).status).toBe(204);
      }
      const limited = await requestReset('spray-final@test.acceso.local');
      expect(limited.status).toBe(429);
      expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    });
  });

  describe('complete', () => {
    it('sets the new password and signs the account out of every existing session', async () => {
      const user = await createUser(prisma);
      const phone = await login(user.email, TEST_PASSWORD);
      const laptop = await login(user.email, TEST_PASSWORD);
      await requestReset(user.email);
      const [token] = sentResetTokens();

      const response = await http()
        .post('/api/v1/auth/password-reset/complete')
        .send({ token, password: NEW_PASSWORD });
      expect(response.status).toBe(204);

      expect((await login(user.email, TEST_PASSWORD)).status).toBe(401);
      expect((await login(user.email, NEW_PASSWORD)).status).toBe(200);
      // Existing access tokens and refresh cookies from before the reset are dead.
      for (const session of [phone, laptop]) {
        const me = await http()
          .get('/api/v1/auth/me')
          .set('Authorization', `Bearer ${session.body.accessToken as string}`);
        expect(me.status).toBe(401);
        const cookie = extractCookie(
          session.headers['set-cookie'] as unknown as string[],
          'refreshToken',
        );
        const refreshed = await http()
          .post('/api/v1/auth/refresh')
          .set('Origin', TRUSTED_ORIGIN)
          .set('Cookie', `refreshToken=${cookie}`);
        expect(refreshed.status).toBe(401);
      }
      const audit = await prisma.auditEvent.findFirstOrThrow({
        where: { action: 'PASSWORD_RESET_COMPLETED' },
      });
      expect(audit.metadata).toEqual({ revokedSessions: 2 });
    });

    it('rejects reusing a link that was already used', async () => {
      const user = await createUser(prisma);
      await requestReset(user.email);
      const [token] = sentResetTokens();
      const complete = () =>
        http().post('/api/v1/auth/password-reset/complete').send({ token, password: NEW_PASSWORD });

      expect((await complete()).status).toBe(204);
      const reuse = await complete();
      expect(reuse.status).toBe(400);
      expect(reuse.body.error.code).toBe('AUTH_PASSWORD_RESET_TOKEN_INVALID');
    });

    it('rejects an expired link and leaves the password unchanged', async () => {
      const user = await createUser(prisma);
      await requestReset(user.email);
      const [token] = sentResetTokens();
      await prisma.passwordResetToken.updateMany({
        where: { userId: user.id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });

      const response = await http()
        .post('/api/v1/auth/password-reset/complete')
        .send({ token, password: NEW_PASSWORD });

      expect(response.status).toBe(400);
      expect((await login(user.email, TEST_PASSWORD)).status).toBe(200);
    });

    it('accepts exactly one of two concurrent submissions of the same link', async () => {
      const user = await createUser(prisma);
      await requestReset(user.email);
      const [token] = sentResetTokens();

      const statuses = (
        await Promise.all(
          ['First-new-password-1', 'Second-new-password-2'].map((password) =>
            http().post('/api/v1/auth/password-reset/complete').send({ token, password }),
          ),
        )
      )
        .map((response) => response.status)
        .sort();

      expect(statuses).toEqual([204, 400]);
    });

    it('refuses a link once the account has been disabled', async () => {
      const user = await createUser(prisma);
      await requestReset(user.email);
      const [token] = sentResetTokens();
      await prisma.user.update({ where: { id: user.id }, data: { status: 'DISABLED' } });

      const response = await http()
        .post('/api/v1/auth/password-reset/complete')
        .send({ token, password: NEW_PASSWORD });
      expect(response.status).toBe(400);
    });

    it('validates the new password length', async () => {
      const response = await http()
        .post('/api/v1/auth/password-reset/complete')
        .send({ token: 'anything', password: 'short' });
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });
  });
});
