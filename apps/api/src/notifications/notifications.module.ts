import { ManualEmailNotificationProvider } from './providers/manual-email-notification.provider.js';
import { Module } from '@nestjs/common';
import type { Env } from '@acceso/config';
import { ENV } from '../config/env.module.js';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsService } from './notifications.service.js';
import { DevEmailNotificationProvider } from './providers/dev-email-notification.provider.js';
import { ResendEmailNotificationProvider } from './providers/resend-email-notification.provider.js';
import {
  EMAIL_NOTIFICATION_PROVIDER,
  type EmailNotificationProvider,
} from './providers/email-notification-provider.interface.js';
import {
  WHATSAPP_NOTIFICATION_PROVIDER,
  type WhatsAppNotificationProvider,
} from './providers/whatsapp-notification-provider.interface.js';
import { MetaWhatsAppCloudProvider } from './providers/meta-whatsapp-cloud.provider.js';
import { NotificationsWorker } from './notifications.worker.js';

/**
 * Account delivery is selected per installation: private manual outbox,
 * optional Resend, or test/development capture. Real deployments must
 * explicitly configure manual or Resend delivery; no vendor key is shared.
 */
@Module({
  controllers: [NotificationsController],
  providers: [
    NotificationsService,
    NotificationsWorker,
    DevEmailNotificationProvider,
    {
      // null (disabled) unless configured; env validation guarantees the
      // credentials are present when WHATSAPP_PROVIDER=meta.
      provide: WHATSAPP_NOTIFICATION_PROVIDER,
      useFactory: (env: Env): WhatsAppNotificationProvider | null =>
        env.WHATSAPP_PROVIDER === 'meta'
          ? new MetaWhatsAppCloudProvider({
              accessToken: env.WHATSAPP_ACCESS_TOKEN!,
              phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID!,
              apiVersion: env.WHATSAPP_API_VERSION!,
              templates: { visitor_entered: env.WHATSAPP_TEMPLATE_VISITOR_ENTERED! },
              language: env.WHATSAPP_TEMPLATE_LANGUAGE,
            })
          : null,
      inject: [ENV],
    },
    {
      provide: EMAIL_NOTIFICATION_PROVIDER,
      useFactory: (
        env: Env,
        devProvider: DevEmailNotificationProvider,
      ): EmailNotificationProvider => {
        if (env.EMAIL_PROVIDER === 'manual' && env.EMAIL_OUTBOX_DIR) {
          return new ManualEmailNotificationProvider(env.EMAIL_OUTBOX_DIR);
        }
        if (env.EMAIL_PROVIDER === 'resend' && env.RESEND_API_KEY && env.EMAIL_FROM) {
          return new ResendEmailNotificationProvider(env.RESEND_API_KEY, env.EMAIL_FROM);
        }
        if (
          env.EMAIL_PROVIDER === 'resend' ||
          env.NODE_ENV === 'production' ||
          env.NODE_ENV === 'staging'
        ) {
          throw new Error(
            'Resend delivery is not configured. Set EMAIL_PROVIDER, RESEND_API_KEY, and EMAIL_FROM.',
          );
        }
        return devProvider;
      },
      inject: [ENV, DevEmailNotificationProvider],
    },
  ],
  exports: [NotificationsService, DevEmailNotificationProvider, EMAIL_NOTIFICATION_PROVIDER],
})
export class NotificationsModule {}
