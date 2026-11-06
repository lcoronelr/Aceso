import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import {
  createInvitationSchema,
  listInvitationsQuerySchema,
  revokeAccessPassSchema,
  revokeInvitationSchema,
  type CreateInvitationRequest,
  type ListInvitationsQuery,
  type RevokeAccessPassRequest,
  type RevokeInvitationRequest,
} from '@acceso/validation';
import type {
  AccessPassSummaryDto,
  CreateInvitationResponseDto,
  InvitationDto,
  PaginatedDto,
} from '@acceso/types';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { RateLimit } from '../common/decorators/rate-limit.decorator.js';
import { RateLimitGuard } from '../common/guards/rate-limit.guard.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import type { AuthContext } from '../auth/auth-context.js';
import { AccessPassesService } from '../access-passes/access-passes.service.js';
import { InvitationsService } from './invitations.service.js';

/**
 * Resident-owned invitations, scoped entirely by the authenticated
 * user's own id — same self-service pattern as MeController's
 * /me/units and /me/gates. There is no :organizationId route param: a
 * resident's own units already determine which organization an
 * invitation belongs to (see InvitationsService.assertResidentOwnsUnit).
 */
@Controller('me/invitations')
export class InvitationsController {
  constructor(
    private readonly invitationsService: InvitationsService,
    private readonly accessPassesService: AccessPassesService,
  ) {}

  @Get()
  async list(
    @CurrentUser() user: AuthContext,
    @Query(new ZodValidationPipe(listInvitationsQuerySchema)) query: ListInvitationsQuery,
  ): Promise<PaginatedDto<InvitationDto>> {
    return this.invitationsService.list(user.userId, query);
  }

  @Post()
  @UseGuards(RateLimitGuard)
  @RateLimit({ scope: 'invitation-create', key: 'user', limit: 20, windowSeconds: 300 })
  async create(
    @CurrentUser() user: AuthContext,
    @Body(new ZodValidationPipe(createInvitationSchema)) body: CreateInvitationRequest,
    @Req() req: Request,
  ): Promise<CreateInvitationResponseDto> {
    return this.invitationsService.create(user.userId, body, {
      userId: user.userId,
      ipAddress: req.ip,
      requestId: req.id,
    });
  }

  @Get(':invitationId')
  async getDetail(
    @CurrentUser() user: AuthContext,
    @Param('invitationId') invitationId: string,
  ): Promise<InvitationDto> {
    return this.invitationsService.getDetail(user.userId, invitationId);
  }

  @Post(':invitationId/revoke')
  async revoke(
    @CurrentUser() user: AuthContext,
    @Param('invitationId') invitationId: string,
    @Body(new ZodValidationPipe(revokeInvitationSchema)) body: RevokeInvitationRequest,
    @Req() req: Request,
  ): Promise<InvitationDto> {
    return this.invitationsService.revoke(user.userId, invitationId, body, {
      userId: user.userId,
      ipAddress: req.ip,
      requestId: req.id,
    });
  }

  @Post(':invitationId/pass/revoke')
  async revokePass(
    @CurrentUser() user: AuthContext,
    @Param('invitationId') invitationId: string,
    @Body(new ZodValidationPipe(revokeAccessPassSchema)) body: RevokeAccessPassRequest,
    @Req() req: Request,
  ): Promise<AccessPassSummaryDto> {
    return this.accessPassesService.revokeForInvitation(user.userId, invitationId, body, {
      userId: user.userId,
      ipAddress: req.ip,
      requestId: req.id,
    });
  }
}
