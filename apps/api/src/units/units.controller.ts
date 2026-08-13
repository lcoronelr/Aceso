import { Body, Controller, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import {
  createUnitSchema,
  listUnitsQuerySchema,
  updateUnitSchema,
  type CreateUnitRequest,
  type ListUnitsQuery,
  type UpdateUnitRequest,
} from '@acceso/validation';
import type { PaginatedDto, UnitDetailDto, UnitDto } from '@acceso/types';
import { OrganizationRolesGuard } from '../common/guards/organization-roles.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import type { AuthContext } from '../auth/auth-context.js';
import { UnitsService } from './units.service.js';

@Controller('organizations/:organizationId/units')
@UseGuards(OrganizationRolesGuard)
@Roles('ORGANIZATION_ADMIN')
export class UnitsController {
  constructor(private readonly unitsService: UnitsService) {}

  @Get()
  async list(
    @Param('organizationId') organizationId: string,
    @Query(new ZodValidationPipe(listUnitsQuerySchema)) query: ListUnitsQuery,
  ): Promise<PaginatedDto<UnitDto>> {
    return this.unitsService.list(organizationId, query);
  }

  @Post()
  async create(
    @Param('organizationId') organizationId: string,
    @Body(new ZodValidationPipe(createUnitSchema)) body: CreateUnitRequest,
    @CurrentUser() user: AuthContext,
    @Req() req: Request,
  ): Promise<UnitDto> {
    return this.unitsService.create(organizationId, body, {
      userId: user.userId,
      ipAddress: req.ip,
      requestId: req.id,
    });
  }

  @Get(':unitId')
  async getDetail(
    @Param('organizationId') organizationId: string,
    @Param('unitId') unitId: string,
  ): Promise<UnitDetailDto> {
    return this.unitsService.getDetail(organizationId, unitId);
  }

  @Patch(':unitId')
  async update(
    @Param('organizationId') organizationId: string,
    @Param('unitId') unitId: string,
    @Body(new ZodValidationPipe(updateUnitSchema)) body: UpdateUnitRequest,
    @CurrentUser() user: AuthContext,
    @Req() req: Request,
  ): Promise<UnitDto> {
    return this.unitsService.update(organizationId, unitId, body, {
      userId: user.userId,
      ipAddress: req.ip,
      requestId: req.id,
    });
  }
}
