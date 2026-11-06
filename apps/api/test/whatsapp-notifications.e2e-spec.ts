import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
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
import { setupGateAndPass } from './utils/fixtures.js';
import { accessTokenFor } from './utils/auth.js';

type Message = Parameters<WhatsAppNotificationProvider['send']>[0];

/**
 * A fake in place of Meta's Cloud API. These tests prove authorization,
 * consent binding, outcome classification, and isolation from guard entry —
 * not real delivery, which needs credentials and an approved template
 * (docs/whatsapp-setup.md).
 */
class FakeWhatsApp implements WhatsAppNotificationProvider {
  /** Every request that reached the provider, including ones whose response is lost. */
  received: Message[] = [];
  /** Queue of outcomes for the next calls; default: accepted. */
  outcomes: ('accept' | WhatsAppDeliveryError | 'accept-then-lose-response')[] = [];

  async send(message: Message) {
    const outcome = this.outcomes.shift() ?? 'accept';
    if (outcome instanceof WhatsAppDeliveryError && outcome.kind !== 'ambiguous') throw outcome;
    this.received.push(message);
    if (outcome === 'accept-then-lose-response')
      throw new WhatsAppDeliveryError('TIMEOUT', 'ambiguous');
    if (outcome instanceof WhatsAppDeliveryError) throw outcome;
    return { providerMessageId: `wamid.${this.received.length}` };
  }
}

const PHONE = '+50588881234';

describe('WhatsApp arrival notices (e2e)', () => {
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
    fake.received = [];
    fake.outcomes = [];
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const http = () => request(app.getHttpServer());

  async function scenario(optIn = true) {
    const setup = await setupGateAndPass(prisma, { maxUses: null });
    const residentToken = await accessTokenFor(app, setup.resident.email);
    const preferences = (body: object) =>
      http()
        .patch('/api/v1/me/notifications/preferences')
        .set('Authorization', `Bearer ${residentToken}`)
        .send(body);
    if (optIn) {
      const response = await preferences({
        whatsappEnabled: true,
        whatsappPhone: '+505 8888-1234',
        whatsappConsent: true,
      });
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ whatsappEnabled: true, whatsappPhone: PHONE });
    }
    const guardToken = await accessTokenFor(app, setup.guardUser.email);
    const enter = () =>
      http()
        .post(`/api/v1/security/gates/${setup.gate.id}/entries`)
        .set('Authorization', `Bearer ${guardToken}`)
        .send({ token: setup.rawToken, identityCheck: 'MATCHED', idempotencyKey: randomUUID() });
    return { ...setup, preferences, enter };
  }

  const rows = () => prisma.notification.findMany({ where: { channel: 'WHATSAPP' } });

  /** Waits for the fire-and-forget dispatch after the entry response. */
  async function settled() {
    for (let i = 0; i < 100; i++) {
      const current = await rows();
      if (
        current.length > 0 &&
        current.every((row) => !['PENDING', 'SENDING'].includes(row.status))
      )
        return current;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error('WhatsApp delivery did not settle');
  }

  /** An entry whose first attempt definitely failed but is retryable. */
  async function queuedRetry(s: Awaited<ReturnType<typeof scenario>>) {
    fake.outcomes = [new WhatsAppDeliveryError('META_130429', 'retryable')];
    expect((await s.enter()).body.decision).toBe('AUTHORIZED');
    const [row] = await settled();
    expect(row).toMatchObject({ status: 'FAILED', failureCode: 'META_130429' });
    await prisma.notification.update({ where: { id: row!.id }, data: { scheduledAt: new Date() } });
    return row!;
  }

  describe('outcomes', () => {
    it('records Meta acceptance (not delivery) with the provider message id', async () => {
      const s = await scenario();
      expect((await s.enter()).body.decision).toBe('AUTHORIZED');

      const [row] = await settled();
      expect(row).toMatchObject({
        status: 'ACCEPTED',
        attemptCount: 1,
        providerMessageId: 'wamid.1',
      });
      expect(fake.received).toHaveLength(1);
      expect(fake.received[0]).toMatchObject({
        toPhoneE164: PHONE,
        templateKey: 'visitor_entered',
      });
      expect(fake.received[0]!.parameters[1]).toBe(s.gate.name);
      expect(JSON.stringify(row)).not.toContain('88881234');
    });

    it('marks an accepted-but-unanswered request UNKNOWN and never resends it', async () => {
      const s = await scenario();
      fake.outcomes = ['accept-then-lose-response'];
      await s.enter();

      const [row] = await settled();
      expect(row).toMatchObject({ status: 'UNKNOWN', failureCode: 'TIMEOUT' });
      await prisma.notification.update({
        where: { id: row!.id },
        data: { scheduledAt: new Date() },
      });
      await notifications.retryDueWhatsApp();
      await notifications.deliverWhatsApp(row!.id);
      expect(fake.received).toHaveLength(1);
      expect((await rows())[0]!.status).toBe('UNKNOWN');
    });

    it('retries a definite retryable rejection with backoff, then records acceptance', async () => {
      const s = await scenario();
      const row = await queuedRetry(s);
      await notifications.retryDueWhatsApp();
      expect((await rows())[0]).toMatchObject({
        status: 'ACCEPTED',
        attemptCount: 2,
        failureCode: null,
      });
      expect(fake.received).toHaveLength(1);
      void row;
    });

    it('does not retry a permanent rejection', async () => {
      const s = await scenario();
      fake.outcomes = [new WhatsAppDeliveryError('META_131026', 'permanent')];
      await s.enter();
      const [row] = await settled();
      expect(row).toMatchObject({ status: 'FAILED', attemptCount: WHATSAPP_DELIVERY.maxAttempts });
      await prisma.notification.update({
        where: { id: row!.id },
        data: { scheduledAt: new Date() },
      });
      await notifications.retryDueWhatsApp();
      expect(fake.received).toHaveLength(0);
    });

    it('lets exactly one of several concurrent workers attempt a delivery', async () => {
      const s = await scenario();
      const row = await queuedRetry(s);
      await Promise.all(Array.from({ length: 6 }, () => notifications.deliverWhatsApp(row.id)));
      expect(fake.received).toHaveLength(1);
      expect((await rows())[0]).toMatchObject({ status: 'ACCEPTED', attemptCount: 2 });
    });

    it('never resends when Meta accepted but the result could not be saved', async () => {
      const s = await scenario();
      const row = await queuedRetry(s);
      const update = prisma.notification.update.bind(prisma.notification);
      vi.spyOn(prisma.notification, 'update').mockImplementation(((args: {
        data: { status?: string };
      }) =>
        args.data.status === 'ACCEPTED'
          ? Promise.reject(new Error('database unavailable'))
          : update(args as never)) as never);

      await notifications.deliverWhatsApp(row.id);
      vi.restoreAllMocks();
      expect(fake.received).toHaveLength(1);
      expect((await rows())[0]!.status).toBe('SENDING');

      // After the lease, the sweep records the lost outcome instead of resending.
      await prisma.notification.update({
        where: { id: row.id },
        data: { scheduledAt: new Date(Date.now() - 1000) },
      });
      await notifications.retryDueWhatsApp();
      expect((await rows())[0]).toMatchObject({
        status: 'UNKNOWN',
        failureCode: 'OUTCOME_NOT_RECORDED',
      });
      expect(fake.received).toHaveLength(1);
    });

    it('records the entry whatever happens to the message', async () => {
      for (const outcome of [
        new WhatsAppDeliveryError('META_131026', 'permanent'),
        new WhatsAppDeliveryError('META_130429', 'retryable'),
        'accept-then-lose-response' as const,
      ]) {
        await resetDatabase(prisma);
        const s = await scenario();
        fake.outcomes = [outcome];
        const response = await s.enter();
        expect(response.status).toBe(201);
        expect(response.body.decision).toBe('AUTHORIZED');
        expect(
          await prisma.accessEvent.count({
            where: { accessPassId: s.accessPass.id, eventType: 'ENTRY' },
          }),
        ).toBe(1);
      }

      // Even when queuing the notification itself fails.
      await resetDatabase(prisma);
      const s = await scenario();
      vi.spyOn(prisma.notification, 'create').mockRejectedValue(new Error('outbox down'));
      const response = await s.enter();
      expect(response.status).toBe(201);
      expect(response.body.decision).toBe('AUTHORIZED');
    });
  });

  describe('authorization is re-checked before every attempt', () => {
    async function expectCancelled(reason: string) {
      await notifications.retryDueWhatsApp();
      expect((await rows())[0]).toMatchObject({ status: 'CANCELLED', failureCode: reason });
      expect(fake.received).toHaveLength(0);
      // Cancelled for good.
      await prisma.notification.updateMany({ data: { scheduledAt: new Date() } });
      await notifications.retryDueWhatsApp();
      expect(fake.received).toHaveLength(0);
    }

    it('cancels when the resident’s membership is removed', async () => {
      const s = await scenario();
      await queuedRetry(s);
      await prisma.organizationMembership.updateMany({
        where: { userId: s.resident.id, organizationId: s.organization.id },
        data: { status: 'DISABLED' },
      });
      await expectCancelled('NOT_A_MEMBER');
    });

    it('cancels when the account is disabled', async () => {
      const s = await scenario();
      await queuedRetry(s);
      await prisma.user.update({ where: { id: s.resident.id }, data: { status: 'DISABLED' } });
      await expectCancelled('RECIPIENT_INACTIVE');
    });

    it('cancels when arrival notices are turned off', async () => {
      const s = await scenario();
      await queuedRetry(s);
      expect((await s.preferences({ visitorEntered: false })).status).toBe(200);
      await expectCancelled('TYPE_DISABLED');
    });

    it('cancels when the resident opts out of WhatsApp between attempts', async () => {
      const s = await scenario();
      await queuedRetry(s);
      expect((await s.preferences({ whatsappEnabled: false })).status).toBe(200);
      await expectCancelled('WHATSAPP_DISABLED');
    });

    it('never moves a queued message to a newly consented number', async () => {
      const s = await scenario();
      await queuedRetry(s);
      const changed = await s.preferences({ whatsappPhone: '+50577770000', whatsappConsent: true });
      expect(changed.body).toMatchObject({ whatsappEnabled: true, whatsappPhone: '+50577770000' });
      await expectCancelled('DESTINATION_CHANGED');
    });
  });

  describe('consent is bound to the destination', () => {
    it('records which number the consent applies to, with time and version', async () => {
      const { resident } = await scenario();
      const stored = await prisma.notificationPreference.findUniqueOrThrow({
        where: { userId: resident.id },
      });
      expect(stored).toMatchObject({
        whatsappConsentPhoneE164: PHONE,
        whatsappConsentVersion: expect.stringMatching(/^whatsapp-/),
      });
      expect(stored.whatsappConsentAt).toBeInstanceOf(Date);
    });

    it('turns WhatsApp off when only the number changes, until consent is given for it', async () => {
      const s = await scenario();

      const phoneOnly = await s.preferences({ whatsappPhone: '+50577770000' });
      expect(phoneOnly.status).toBe(200);
      expect(phoneOnly.body).toMatchObject({
        whatsappEnabled: false,
        whatsappPhone: '+50577770000',
      });
      await s.enter();
      expect(await rows()).toHaveLength(0);

      // Re-enabling the new number requires consent for it.
      expect((await s.preferences({ whatsappEnabled: true })).status).toBe(400);
      const reconsent = await s.preferences({ whatsappEnabled: true, whatsappConsent: true });
      expect(reconsent.body).toMatchObject({
        whatsappEnabled: true,
        whatsappPhone: '+50577770000',
      });
      expect(
        (
          await prisma.notificationPreference.findUniqueOrThrow({
            where: { userId: s.resident.id },
          })
        ).whatsappConsentPhoneE164,
      ).toBe('+50577770000');
    });

    it('keeps consent when the same number is only reformatted', async () => {
      const s = await scenario();
      const reformatted = await s.preferences({ whatsappPhone: '+505 (8888) 1234' });
      expect(reformatted.body).toMatchObject({ whatsappEnabled: true, whatsappPhone: PHONE });
      await s.enter();
      expect((await settled())[0]!.status).toBe('ACCEPTED');
    });

    it('treats an opt-in without a bound number (pre-migration) as needing reconfirmation', async () => {
      const s = await scenario();
      await prisma.notificationPreference.update({
        where: { userId: s.resident.id },
        data: { whatsappConsentPhoneE164: null },
      });
      const current = await http()
        .get('/api/v1/me/notifications/preferences')
        .set('Authorization', `Bearer ${await accessTokenFor(app, s.resident.email)}`);
      expect(current.body.whatsappEnabled).toBe(false);
      await s.enter();
      expect(await rows()).toHaveLength(0);
    });

    it('rejects enabling WhatsApp without explicit consent', async () => {
      const s = await scenario(false);
      expect((await s.preferences({ whatsappEnabled: true, whatsappPhone: PHONE })).status).toBe(
        400,
      );
    });
  });

  it('purges WhatsApp delivery rows after the retention period but keeps the in-app inbox', async () => {
    const s = await scenario();
    await s.enter();
    await settled();
    await prisma.notification.updateMany({
      data: {
        createdAt: new Date(Date.now() - (WHATSAPP_DELIVERY.retentionDays + 1) * 86_400_000),
      },
    });
    expect(await notifications.purgeOldWhatsApp()).toBe(1);
    expect(await rows()).toHaveLength(0);
    expect(await prisma.notification.count({ where: { channel: 'IN_APP' } })).toBe(1);
  });

  it('abandons arrival notices that are no longer timely', async () => {
    const s = await scenario();
    const row = await queuedRetry(s);
    await prisma.notification.update({
      where: { id: row.id },
      data: { createdAt: new Date(Date.now() - (WHATSAPP_DELIVERY.maxAgeMinutes + 1) * 60_000) },
    });
    await notifications.deliverWhatsApp(row.id);
    expect(fake.received).toHaveLength(0);
    expect((await rows())[0]).toMatchObject({ status: 'CANCELLED', failureCode: 'EXPIRED' });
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
  });

  it('reports WhatsApp as unavailable and refuses to enable it or record consent', async () => {
    const { resident } = await setupGateAndPass(prisma);
    const token = await accessTokenFor(app, resident.email);
    const http = () => request(app.getHttpServer());

    const preferences = await http()
      .get('/api/v1/me/notifications/preferences')
      .set('Authorization', `Bearer ${token}`);
    expect(preferences.body).toMatchObject({ whatsappAvailable: false, whatsappEnabled: false });

    for (const body of [
      { whatsappEnabled: true, whatsappPhone: PHONE, whatsappConsent: true },
      { whatsappPhone: PHONE, whatsappConsent: true },
    ]) {
      const response = await http()
        .patch('/api/v1/me/notifications/preferences')
        .set('Authorization', `Bearer ${token}`)
        .send(body);
      expect(response.status).toBe(400);
    }
    expect(await prisma.notification.count({ where: { channel: 'WHATSAPP' } })).toBe(0);
  });
});
