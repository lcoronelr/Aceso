import { Module } from '@nestjs/common';
import { ProvisioningModule } from '../provisioning/provisioning.module.js';
import { ResidentsController } from './residents.controller.js';
import { UnitResidentsController } from './unit-residents.controller.js';
import { ResidentsService } from './residents.service.js';

@Module({
  imports: [ProvisioningModule],
  controllers: [ResidentsController, UnitResidentsController],
  providers: [ResidentsService],
  exports: [ResidentsService],
})
export class ResidentsModule {}
