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

/**
 * Exports NotificationsService so other domain modules (visitor
 * registration, security, access-passes, provisioning) can queue
 * notifications/send email without owning any provider/delivery details
 * themselves — the same shape as AuditModule/AuditService.
 *
 * EMAIL_NOTIFICATION_PROVIDER binds to ResendEmailNotificationProvider
 * only when env.EMAIL_PROVIDER === 'resend' and both RESEND_API_KEY and
 * EMAIL_FROM are actually set; otherwise it falls back to
 * DevEmailNotificationProvider (never sends, just logs + captures) —
 * local dev and CI never need a real Resend key. Swapping providers is
 * this one factory, not a change to any call site.
 */
@Module({
  controllers: [NotificationsController],
  providers: [
    NotificationsService,
    DevEmailNotificationProvider,
    {
      provide: EMAIL_NOTIFICATION_PROVIDER,
      useFactory: (
        env: Env,
        devProvider: DevEmailNotificationProvider,
      ): EmailNotificationProvider => {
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
