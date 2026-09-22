import 'reflect-metadata';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { EmailDeliveryError } from '../src/notifications/providers/email-notification-provider.interface.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { DevEmailNotificationProvider } from '../src/notifications/providers/dev-email-notification.provider.js';
import { createTestApp } from './utils/test-app.js';
import { resetDatabase } from './utils/reset-database.js';
import { createUser, createUserWithMembership } from './utils/fixtures.js';
import { accessTokenFor } from './utils/auth.js';

/**
 * Confirms ProvisioningService.sendActivationEmail actually fires
 * (through the injected EmailNotificationProvider) for every
 * provisioning path — resident, guard, and the platform super admin's
 * new-organization flow — not just that the activation URL comes back
 * in the response body. This is a separate code path from
 * NotificationsService's preference-gated outbox (see
 * ProvisioningService's class doc comment), so it needs its own
 * coverage rather than relying on notifications.e2e-spec.ts.
 */
describe('Activation email on provisioning (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let emailProvider: DevEmailNotificationProvider;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    emailProvider = app.get(DevEmailNotificationProvider);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
    emailProvider.reset();
  });

  it('sends an account_activation email when a resident is provisioned', async () => {
    const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
    const token = await accessTokenFor(app, user.email);

    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${organization.id}/residents`)
      .set('Authorization', `Bearer ${token}`)
      .send({ email: 'new.resident@test.acceso.local', fullName: 'New Resident' });

    const sent = emailProvider
      .getCaptured()
      .find((message) => message.to === 'new.resident@test.acceso.local');
    expect(sent).toBeTruthy();
    expect(sent?.templateKey).toBe('account_activation');
    expect(String(sent?.payload.activationUrl)).toMatch(/\/activate\?token=/);
  });

  it('sends an account_activation email when a guard is provisioned', async () => {
    const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
    const token = await accessTokenFor(app, user.email);

    await request(app.getHttpServer())
      .post(`/api/v1/organizations/${organization.id}/guards`)
      .set('Authorization', `Bearer ${token}`)
      .send({ email: 'new.guard@test.acceso.local', fullName: 'New Guard' });

    const sent = emailProvider
      .getCaptured()
      .find((message) => message.to === 'new.guard@test.acceso.local');
    expect(sent).toBeTruthy();
    expect(sent?.templateKey).toBe('account_activation');
  });

  it('sends an account_activation email to the new admin when a platform super admin creates an organization', async () => {
    const superAdmin = await createUser(prisma, { platformRole: 'PLATFORM_SUPER_ADMIN' });
    const token = await accessTokenFor(app, superAdmin.email);

    await request(app.getHttpServer())
      .post('/api/v1/platform/organizations')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Residencial Correo',
        adminFullName: 'Admin Correo',
        adminEmail: 'admin.correo@test.acceso.local',
      });

    const sent = emailProvider
      .getCaptured()
      .find((message) => message.to === 'admin.correo@test.acceso.local');
    expect(sent).toBeTruthy();
    expect(sent?.templateKey).toBe('account_activation');
  });

  it('sends a fresh account_activation email on resend-activation', async () => {
    const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
    const token = await accessTokenFor(app, user.email);

    const provision = await request(app.getHttpServer())
      .post(`/api/v1/organizations/${organization.id}/residents`)
      .set('Authorization', `Bearer ${token}`)
      .send({ email: 'resend.me@test.acceso.local', fullName: 'Resend Me' });

    emailProvider.reset();

    await request(app.getHttpServer())
      .post(
        `/api/v1/organizations/${organization.id}/residents/${provision.body.membership.membershipId}/resend-activation`,
      )
      .set('Authorization', `Bearer ${token}`);

    const sent = emailProvider
      .getCaptured()
      .find((message) => message.to === 'resend.me@test.acceso.local');
    expect(sent).toBeTruthy();
  });
  it('keeps the resident and returns a safe delivery failure that can be resent', async () => {
    const { user, organization } = await createUserWithMembership(prisma, 'ORGANIZATION_ADMIN');
    const token = await accessTokenFor(app, user.email);
    const send = vi
      .spyOn(emailProvider, 'send')
      .mockRejectedValueOnce(new EmailDeliveryError('EMAIL_TEST_SENDER_RESTRICTED'));
    try {
      const response = await request(app.getHttpServer())
        .post(`/api/v1/organizations/${organization.id}/residents`)
        .set('Authorization', `Bearer ${token}`)
        .send({ email: 'failed-email@test.acceso.local', fullName: 'Saved Resident' });
      expect(response.status).toBe(201);
      expect(response.body.activation).toMatchObject({
        required: true,
        deliveryStatus: 'FAILED',
        deliveryError: 'EMAIL_TEST_SENDER_RESTRICTED',
      });
      const membershipId = response.body.membership.membershipId;
      const stored = await prisma.activationToken.findFirstOrThrow({ where: { membershipId } });
      expect(stored.deliveryError).toBe('EMAIL_TEST_SENDER_RESTRICTED');
      const retry = await request(app.getHttpServer())
        .post(
          `/api/v1/organizations/${organization.id}/residents/${membershipId}/resend-activation`,
        )
        .set('Authorization', `Bearer ${token}`);
      expect(retry.status).toBe(201);
      expect(retry.body.deliveryStatus).toBe('DEVELOPMENT');
      expect(retry.body.activationUrl).not.toBe(response.body.activation.activationUrl);
    } finally {
      send.mockRestore();
    }
  });
});
