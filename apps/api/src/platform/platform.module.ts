import { Module } from '@nestjs/common';
import { OrganizationsModule } from '../organizations/organizations.module.js';
import { UnitsModule } from '../units/units.module.js';
import { AccessModule } from '../access/access.module.js';
import { ProvisioningModule } from '../provisioning/provisioning.module.js';
import { PlatformController } from './platform.controller.js';
import { PlatformService } from './platform.service.js';

@Module({
  imports: [OrganizationsModule, UnitsModule, AccessModule, ProvisioningModule],
  controllers: [PlatformController],
  providers: [PlatformService],
})
export class PlatformModule {}
