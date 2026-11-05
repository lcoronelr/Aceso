import { Module } from '@nestjs/common';
import { ProvisioningModule } from '../provisioning/provisioning.module.js';
import { ResidentsController } from './residents.controller.js';
import { UnitResidentsController } from './unit-residents.controller.js';
import { ResidentsService } from './residents.service.js';
import { ResidentImportService } from './resident-import.service.js';

@Module({
  imports: [ProvisioningModule],
  controllers: [ResidentsController, UnitResidentsController],
  providers: [ResidentsService, ResidentImportService],
  exports: [ResidentsService],
})
export class ResidentsModule {}
