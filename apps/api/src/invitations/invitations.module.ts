import { Module } from '@nestjs/common';
import { AccessPassesModule } from '../access-passes/access-passes.module.js';
import { InvitationsController } from './invitations.controller.js';
import { InvitationResolveController } from './invitation-resolve.controller.js';
import { InvitationsService } from './invitations.service.js';

@Module({
  imports: [AccessPassesModule],
  controllers: [InvitationsController, InvitationResolveController],
  providers: [InvitationsService],
})
export class InvitationsModule {}
