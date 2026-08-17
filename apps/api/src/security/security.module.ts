import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { AccessModule } from '../access/access.module.js';
import { SecurityController } from './security.controller.js';
import { SecurityService } from './security.service.js';
import { GuardGateAccessResolver } from './guard-gate-access.util.js';

@Module({
  imports: [NotificationsModule, AccessModule],
  controllers: [SecurityController],
  providers: [SecurityService, GuardGateAccessResolver],
})
export class SecurityModule {}
