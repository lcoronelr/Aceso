import { Module } from '@nestjs/common';
import { InvitationsController } from './invitations.controller.js';
import { InvitationResolveController } from './invitation-resolve.controller.js';
import { InvitationsService } from './invitations.service.js';

@Module({
  controllers: [InvitationsController, InvitationResolveController],
  providers: [InvitationsService],
})
export class InvitationsModule {}
