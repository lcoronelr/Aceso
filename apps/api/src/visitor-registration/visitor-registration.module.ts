import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { VehiclesModule } from '../vehicles/vehicles.module.js';
import { VisitorRegistrationController } from './visitor-registration.controller.js';
import { VisitorRegistrationService } from './visitor-registration.service.js';

@Module({
  imports: [NotificationsModule, VehiclesModule],
  controllers: [VisitorRegistrationController],
  providers: [VisitorRegistrationService],
})
export class VisitorRegistrationModule {}
