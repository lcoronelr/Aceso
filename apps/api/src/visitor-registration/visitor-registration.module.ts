import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { VisitorRegistrationController } from './visitor-registration.controller.js';
import { VisitorRegistrationService } from './visitor-registration.service.js';

@Module({
  imports: [NotificationsModule],
  controllers: [VisitorRegistrationController],
  providers: [VisitorRegistrationService],
})
export class VisitorRegistrationModule {}
