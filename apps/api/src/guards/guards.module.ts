import { Module } from '@nestjs/common';
import { ProvisioningModule } from '../provisioning/provisioning.module.js';
import { GuardsController } from './guards.controller.js';
import { GateGuardsController } from './gate-guards.controller.js';
import { GuardsService } from './guards.service.js';

@Module({
  imports: [ProvisioningModule],
  controllers: [GuardsController, GateGuardsController],
  providers: [GuardsService],
  exports: [GuardsService],
})
export class GuardsModule {}
