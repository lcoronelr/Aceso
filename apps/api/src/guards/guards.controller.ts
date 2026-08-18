import { Body, Controller, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import {
  listGuardsQuerySchema,
  provisionGuardSchema,
  updateGuardMembershipSchema,
  type ListGuardsQuery,
  type ProvisionGuardRequest,
  type UpdateGuardMembershipRequest,
} from '@acceso/validation';
import type {
  ActivationInfoDto,
  GuardMembershipDto,
  PaginatedDto,
  ProvisionGuardResponseDto,
} from '@acceso/types';
import { OrganizationRolesGuard } from '../common/guards/organization-roles.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import type { AuthContext } from '../auth/auth-context.js';
import { GuardsService } from './guards.service.js';

@Controller('organizations/:organizationId/guards')
@UseGuards(OrganizationRolesGuard)
@Roles('ORGANIZATION_ADMIN')
export class GuardsController {
  constructor(private readonly guardsService: GuardsService) {}

  @Get()
  async list(
    @Param('organizationId') organizationId: string,
    @Query(new ZodValidationPipe(listGuardsQuerySchema)) query: ListGuardsQuery,
  ): Promise<PaginatedDto<GuardMembershipDto>> {
    return this.guardsService.list(organizationId, query);
  }

  @Post()
  async provision(
    @Param('organizationId') organizationId: string,
    @Body(new ZodValidationPipe(provisionGuardSchema)) body: ProvisionGuardRequest,
    @CurrentUser() user: AuthContext,
    @Req() req: Request,
  ): Promise<ProvisionGuardResponseDto> {
    return this.guardsService.provision(organizationId, body, {
      userId: user.userId,
      ipAddress: req.ip,
      requestId: req.id,
    });
  }

  @Get(':membershipId')
  async getDetail(
    @Param('organizationId') organizationId: string,
    @Param('membershipId') membershipId: string,
  ): Promise<GuardMembershipDto> {
    return this.guardsService.getDetail(organizationId, membershipId);
  }

  @Patch(':membershipId')
  async update(
    @Param('organizationId') organizationId: string,
    @Param('membershipId') membershipId: string,
    @Body(new ZodValidationPipe(updateGuardMembershipSchema)) body: UpdateGuardMembershipRequest,
    @CurrentUser() user: AuthContext,
    @Req() req: Request,
  ): Promise<GuardMembershipDto> {
    return this.guardsService.updateStatus(organizationId, membershipId, body.status, {
      userId: user.userId,
      ipAddress: req.ip,
      requestId: req.id,
    });
  }

  @Post(':membershipId/resend-activation')
  async resendActivation(
    @Param('organizationId') organizationId: string,
    @Param('membershipId') membershipId: string,
    @CurrentUser() user: AuthContext,
    @Req() req: Request,
  ): Promise<ActivationInfoDto> {
    return this.guardsService.resendActivation(organizationId, membershipId, {
      userId: user.userId,
      ipAddress: req.ip,
      requestId: req.id,
    });
  }
}
