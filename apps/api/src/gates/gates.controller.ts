import { Body, Controller, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import {
  createGateSchema,
  listGatesQuerySchema,
  updateGateSchema,
  type CreateGateRequest,
  type ListGatesQuery,
  type UpdateGateRequest,
} from '@acceso/validation';
import type { GateDetailDto, GateDto, PaginatedDto } from '@acceso/types';
import { OrganizationRolesGuard } from '../common/guards/organization-roles.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import type { AuthContext } from '../auth/auth-context.js';
import { GatesService } from './gates.service.js';

@Controller('organizations/:organizationId/gates')
@UseGuards(OrganizationRolesGuard)
@Roles('ORGANIZATION_ADMIN')
export class GatesController {
  constructor(private readonly gatesService: GatesService) {}

  @Get()
  async list(
    @Param('organizationId') organizationId: string,
    @Query(new ZodValidationPipe(listGatesQuerySchema)) query: ListGatesQuery,
  ): Promise<PaginatedDto<GateDto>> {
    return this.gatesService.list(organizationId, query);
  }

  @Post()
  async create(
    @Param('organizationId') organizationId: string,
    @Body(new ZodValidationPipe(createGateSchema)) body: CreateGateRequest,
    @CurrentUser() user: AuthContext,
    @Req() req: Request,
  ): Promise<GateDto> {
    return this.gatesService.create(organizationId, body, {
      userId: user.userId,
      ipAddress: req.ip,
      requestId: req.id,
    });
  }

  @Get(':gateId')
  async getDetail(
    @Param('organizationId') organizationId: string,
    @Param('gateId') gateId: string,
  ): Promise<GateDetailDto> {
    return this.gatesService.getDetail(organizationId, gateId);
  }

  @Patch(':gateId')
  async update(
    @Param('organizationId') organizationId: string,
    @Param('gateId') gateId: string,
    @Body(new ZodValidationPipe(updateGateSchema)) body: UpdateGateRequest,
    @CurrentUser() user: AuthContext,
    @Req() req: Request,
  ): Promise<GateDto> {
    return this.gatesService.update(organizationId, gateId, body, {
      userId: user.userId,
      ipAddress: req.ip,
      requestId: req.id,
    });
  }
}
