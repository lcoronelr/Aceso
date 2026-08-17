import { Module } from '@nestjs/common';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsService } from './notifications.service.js';
import { DevEmailNotificationProvider } from './providers/dev-email-notification.provider.js';
import { EMAIL_NOTIFICATION_PROVIDER } from './providers/email-notification-provider.interface.js';

/**
 * Exports NotificationsService so other domain modules (visitor
 * registration, security, access-passes) can queue notifications without
 * owning any provider/delivery details themselves — the same shape as
 * AuditModule/AuditService. Only one EmailNotificationProvider binding
 * exists (DevEmailNotificationProvider); swapping in a real provider
 * later is a one-line change here, not a change to any call site.
 */
@Module({
  controllers: [NotificationsController],
  providers: [
    NotificationsService,
    DevEmailNotificationProvider,
    { provide: EMAIL_NOTIFICATION_PROVIDER, useExisting: DevEmailNotificationProvider },
  ],
  exports: [NotificationsService, DevEmailNotificationProvider],
})
export class NotificationsModule {}
