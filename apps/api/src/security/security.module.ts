import { Module } from '@nestjs/common';
import { SecurityController } from './security.controller.js';
import { SecurityService } from './security.service.js';
import { GuardGateAccessResolver } from './guard-gate-access.util.js';

@Module({
  controllers: [SecurityController],
  providers: [SecurityService, GuardGateAccessResolver],
})
export class SecurityModule {}
