import { Body, Controller, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import {
  listResidentsQuerySchema,
  provisionResidentSchema,
  updateResidentMembershipSchema,
  type ListResidentsQuery,
  type ProvisionResidentRequest,
  type UpdateResidentMembershipRequest,
} from '@acceso/validation';
import type {
  ActivationInfoDto,
  PaginatedDto,
  ProvisionResidentResponseDto,
  ResidentMembershipDto,
} from '@acceso/types';
import { OrganizationRolesGuard } from '../common/guards/organization-roles.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import type { AuthContext } from '../auth/auth-context.js';
import { ResidentsService } from './residents.service.js';

@Controller('organizations/:organizationId/residents')
@UseGuards(OrganizationRolesGuard)
@Roles('ORGANIZATION_ADMIN')
export class ResidentsController {
  constructor(private readonly residentsService: ResidentsService) {}

  @Get()
  async list(
    @Param('organizationId') organizationId: string,
    @Query(new ZodValidationPipe(listResidentsQuerySchema)) query: ListResidentsQuery,
  ): Promise<PaginatedDto<ResidentMembershipDto>> {
    return this.residentsService.list(organizationId, query);
  }

  @Post()
  async provision(
    @Param('organizationId') organizationId: string,
    @Body(new ZodValidationPipe(provisionResidentSchema)) body: ProvisionResidentRequest,
    @CurrentUser() user: AuthContext,
    @Req() req: Request,
  ): Promise<ProvisionResidentResponseDto> {
    return this.residentsService.provision(organizationId, body, {
      userId: user.userId,
      ipAddress: req.ip,
      requestId: req.id,
    });
  }

  @Get(':membershipId')
  async getDetail(
    @Param('organizationId') organizationId: string,
    @Param('membershipId') membershipId: string,
  ): Promise<ResidentMembershipDto> {
    return this.residentsService.getDetail(organizationId, membershipId);
  }

  @Patch(':membershipId')
  async update(
    @Param('organizationId') organizationId: string,
    @Param('membershipId') membershipId: string,
    @Body(new ZodValidationPipe(updateResidentMembershipSchema))
    body: UpdateResidentMembershipRequest,
    @CurrentUser() user: AuthContext,
    @Req() req: Request,
  ): Promise<ResidentMembershipDto> {
    return this.residentsService.updateStatus(organizationId, membershipId, body.status, {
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
    return this.residentsService.resendActivation(organizationId, membershipId, {
      userId: user.userId,
      ipAddress: req.ip,
      requestId: req.id,
    });
  }
}
