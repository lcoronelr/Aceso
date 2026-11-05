import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import {
  NotificationsService,
  WHATSAPP_DELIVERY,
} from '../src/notifications/notifications.service.js';
import {
  WHATSAPP_NOTIFICATION_PROVIDER,
  WhatsAppDeliveryError,
  type WhatsAppNotificationProvider,
} from '../src/notifications/providers/whatsapp-notification-provider.interface.js';
import { createTestApp } from './utils/test-app.js';
import { resetDatabase } from './utils/reset-database.js';
import { resetRateLimits } from './utils/reset-rate-limits.js';
import { setupGateAndPass } from './utils/fixtures.js';
import { accessTokenFor } from './utils/auth.js';

/**
 * Uses a fake in place of Meta's Cloud API: these tests prove the outbox,
 * consent, retry, idempotency, and isolation behavior — not real delivery,
 * which needs real credentials and an approved template
 * (docs/whatsapp-setup.md).
 */
class FakeWhatsApp implements WhatsAppNotificationProvider {
  sent: Parameters<WhatsAppNotificationProvider['send']>[0][] = [];
  failures: WhatsAppDeliveryError[] = [];

  async send(message: Parameters<WhatsAppNotificationProvider['send']>[0]) {
    const failure = this.failures.shift();
    if (failure) throw failure;
    this.sent.push(message);
  }
}

const PHONE = '+50588881234';

describe('WhatsApp arrival notifications (e2e)', () => {
  const fake = new FakeWhatsApp();
  let app: INestApplication;
  let prisma: PrismaService;
  let notifications: NotificationsService;

  beforeAll(async () => {
    app = await createTestApp({}, [{ provide: WHATSAPP_NOTIFICATION_PROVIDER, useValue: fake }]);
    prisma = app.get(PrismaService);
    notifications = app.get(NotificationsService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
    await resetRateLimits(app);
    fake.sent = [];
    fake.failures = [];
  });

  async function scenario(optIn = true) {
    const setup = await setupGateAndPass(prisma, { maxUses: null });
    const residentToken = await accessTokenFor(app, setup.resident.email);
    if (optIn) {
      const response = await request(app.getHttpServer())
        .patch('/api/v1/me/notifications/preferences')
        .set('Authorization', `Bearer ${residentToken}`)
        .send({ whatsappEnabled: true, whatsappPhone: '+505 8888-1234', whatsappConsent: true });
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        whatsappEnabled: true,
        whatsappPhone: PHONE,
        whatsappAvailable: true,
      });
    }
    const guardToken = await accessTokenFor(app, setup.guardUser.email);
    const enter = () =>
      request(app.getHttpServer())
        .post(`/api/v1/security/gates/${setup.gate.id}/entries`)
        .set('Authorization', `Bearer ${guardToken}`)
        .send({ token: setup.rawToken, identityCheck: 'MATCHED', idempotencyKey: randomUUID() });
    return { ...setup, residentToken, enter };
  }

  const whatsappRows = () => prisma.notification.findMany({ where: { channel: 'WHATSAPP' } });

  /** Waits for the fire-and-forget dispatch that follows the entry response. */
  async function settled() {
    for (let i = 0; i < 100; i++) {
      const rows = await whatsappRows();
      if (rows.length > 0 && rows.every((row) => row.status !== 'PENDING')) return rows;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error('WhatsApp delivery did not settle');
  }

  it('sends an opted-in resident one approved-template message per arrival', async () => {
    const { enter, gate } = await scenario();

    expect((await enter()).body.decision).toBe('AUTHORIZED');

    const [row] = await settled();
    expect(row).toMatchObject({ status: 'SENT', attemptCount: 1 });
    expect(fake.sent).toHaveLength(1);
    expect(fake.sent[0]).toMatchObject({ toPhoneE164: PHONE, templateKey: 'visitor_entered' });
    expect(fake.sent[0]!.parameters[1]).toBe(gate.name);
    // The phone number is never copied into the notification row.
    expect(JSON.stringify(row)).not.toContain('88881234');
  });

  it('records consent time and wording version when opting in', async () => {
    const { resident } = await scenario();
    const preference = await prisma.notificationPreference.findUniqueOrThrow({
      where: { userId: resident.id },
    });
    expect(preference.whatsappConsentAt).toBeInstanceOf(Date);
    expect(preference.whatsappConsentVersion).toMatch(/^whatsapp-/);
  });

  it('sends nothing to residents who have not opted in', async () => {
    const { enter } = await scenario(false);
    await enter();
    expect(await whatsappRows()).toHaveLength(0);
    expect(fake.sent).toHaveLength(0);
  });

  it('records the entry even when WhatsApp delivery fails, then retries with backoff', async () => {
    const { enter, accessPass } = await scenario();
    fake.failures = [new WhatsAppDeliveryError('HTTP_503', true)];

    const response = await enter();
    expect(response.status).toBe(201);
    expect(response.body.decision).toBe('AUTHORIZED');
    expect(
      await prisma.accessEvent.count({
        where: { accessPassId: accessPass.id, eventType: 'ENTRY' },
      }),
    ).toBe(1);

    let [row] = await settled();
    expect(row).toMatchObject({ status: 'FAILED', failureCode: 'HTTP_503', attemptCount: 1 });
    expect(row!.scheduledAt!.getTime()).toBeGreaterThan(Date.now());

    // Not due yet: the sweep leaves it alone.
    await notifications.retryDueWhatsApp();
    expect(fake.sent).toHaveLength(0);

    await prisma.notification.update({ where: { id: row!.id }, data: { scheduledAt: new Date() } });
    await notifications.retryDueWhatsApp();
    [row] = await whatsappRows();
    expect(row).toMatchObject({ status: 'SENT', attemptCount: 2, failureCode: null });
    expect(fake.sent).toHaveLength(1);
  });

  it('does not retry permanent failures, and gives up after the attempt limit', async () => {
    const { enter } = await scenario();
    fake.failures = [new WhatsAppDeliveryError('META_131026', false)];
    await enter();
    let [row] = await settled();
    expect(row).toMatchObject({ status: 'FAILED', attemptCount: WHATSAPP_DELIVERY.maxAttempts });
    await prisma.notification.update({ where: { id: row!.id }, data: { scheduledAt: new Date() } });
    await notifications.retryDueWhatsApp();
    [row] = await whatsappRows();
    expect(row!.status).toBe('FAILED');
    expect(fake.sent).toHaveLength(0);
  });

  it('never sends twice when several workers attempt the same delivery at once', async () => {
    const { enter } = await scenario();
    fake.failures = [new WhatsAppDeliveryError('NETWORK', true)];
    await enter();
    const [row] = await settled();
    await prisma.notification.update({ where: { id: row!.id }, data: { scheduledAt: new Date() } });

    await Promise.all(Array.from({ length: 5 }, () => notifications.deliverWhatsApp(row!.id)));

    expect(fake.sent).toHaveLength(1);
    expect((await whatsappRows())[0]).toMatchObject({ status: 'SENT', attemptCount: 2 });
  });

  it('honors an opt-out made before a pending retry', async () => {
    const { enter, residentToken } = await scenario();
    fake.failures = [new WhatsAppDeliveryError('HTTP_429', true)];
    await enter();
    const [row] = await settled();
    await request(app.getHttpServer())
      .patch('/api/v1/me/notifications/preferences')
      .set('Authorization', `Bearer ${residentToken}`)
      .send({ whatsappEnabled: false });
    await prisma.notification.update({ where: { id: row!.id }, data: { scheduledAt: new Date() } });

    await notifications.retryDueWhatsApp();

    expect(fake.sent).toHaveLength(0);
    expect((await whatsappRows())[0]).toMatchObject({ status: 'FAILED', failureCode: 'OPTED_OUT' });
  });

  it('abandons arrival notices that are no longer timely', async () => {
    const { enter } = await scenario();
    fake.failures = [new WhatsAppDeliveryError('HTTP_503', true)];
    await enter();
    const [row] = await settled();
    await prisma.notification.update({
      where: { id: row!.id },
      data: {
        scheduledAt: new Date(),
        createdAt: new Date(Date.now() - (WHATSAPP_DELIVERY.maxAgeMinutes + 1) * 60_000),
      },
    });

    await notifications.deliverWhatsApp(row!.id);

    expect(fake.sent).toHaveLength(0);
    expect((await whatsappRows())[0]).toMatchObject({ status: 'FAILED', failureCode: 'EXPIRED' });
  });

  it('purges WhatsApp delivery rows after the retention period but keeps the in-app inbox', async () => {
    const { enter } = await scenario();
    await enter();
    await settled();
    await prisma.notification.updateMany({
      data: {
        createdAt: new Date(Date.now() - (WHATSAPP_DELIVERY.retentionDays + 1) * 86_400_000),
      },
    });

    expect(await notifications.purgeOldWhatsApp()).toBe(1);
    expect(await whatsappRows()).toHaveLength(0);
    expect(await prisma.notification.count({ where: { channel: 'IN_APP' } })).toBe(1);
  });

  it('rejects enabling WhatsApp without explicit consent', async () => {
    const { residentToken } = await scenario(false);
    const response = await request(app.getHttpServer())
      .patch('/api/v1/me/notifications/preferences')
      .set('Authorization', `Bearer ${residentToken}`)
      .send({ whatsappEnabled: true, whatsappPhone: PHONE });
    expect(response.status).toBe(400);
  });
});

describe('WhatsApp notifications without configuration (e2e)', () => {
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
    await resetRateLimits(app);
  });

  it('reports WhatsApp as unavailable and refuses to enable it', async () => {
    const { resident } = await setupGateAndPass(prisma);
    const token = await accessTokenFor(app, resident.email);

    const preferences = await request(app.getHttpServer())
      .get('/api/v1/me/notifications/preferences')
      .set('Authorization', `Bearer ${token}`);
    expect(preferences.body).toMatchObject({ whatsappAvailable: false, whatsappEnabled: false });

    const enable = await request(app.getHttpServer())
      .patch('/api/v1/me/notifications/preferences')
      .set('Authorization', `Bearer ${token}`)
      .send({ whatsappEnabled: true, whatsappPhone: PHONE, whatsappConsent: true });
    expect(enable.status).toBe(400);
    expect(await prisma.notification.count({ where: { channel: 'WHATSAPP' } })).toBe(0);
  });
});
