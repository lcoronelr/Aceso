import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.js';
import { MembersController } from './members.controller.js';
import { MembersService } from './members.service.js';
import { OrganizationSettingsController } from './organization-settings.controller.js';
import { OrganizationSettingsService } from './organization-settings.service.js';

@Module({
  imports: [AccessModule],
  controllers: [MembersController, OrganizationSettingsController],
  providers: [MembersService, OrganizationSettingsService],
  exports: [OrganizationSettingsService],
})
export class OrganizationsModule {}
