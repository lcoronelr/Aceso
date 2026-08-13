import { Module } from '@nestjs/common';
import { VisitorRegistrationController } from './visitor-registration.controller.js';
import { VisitorRegistrationService } from './visitor-registration.service.js';

@Module({
  controllers: [VisitorRegistrationController],
  providers: [VisitorRegistrationService],
})
export class VisitorRegistrationModule {}
