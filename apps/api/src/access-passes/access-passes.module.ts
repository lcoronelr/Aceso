import { Module } from '@nestjs/common';
import { AccessPassResolveController } from './access-pass-resolve.controller.js';
import { AccessPassesService } from './access-passes.service.js';

@Module({
  controllers: [AccessPassResolveController],
  providers: [AccessPassesService],
  exports: [AccessPassesService],
})
export class AccessPassesModule {}
