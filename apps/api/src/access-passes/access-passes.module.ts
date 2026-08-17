import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { AccessPassResolveController } from './access-pass-resolve.controller.js';
import { AccessPassesService } from './access-passes.service.js';

@Module({
  imports: [NotificationsModule],
  controllers: [AccessPassResolveController],
  providers: [AccessPassesService],
  exports: [AccessPassesService],
})
export class AccessPassesModule {}
