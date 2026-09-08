import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import {
  createVehicleSchema,
  listVehiclesQuerySchema,
  type CreateVehicleRequest,
  type ListVehiclesQuery,
} from '@acceso/validation';
import type { PaginatedDto, VehicleDetailDto, VehicleDto } from '@acceso/types';
import { OrganizationRolesGuard } from '../common/guards/organization-roles.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import type { AuthContext } from '../auth/auth-context.js';
import { VehiclesService } from './vehicles.service.js';

@Controller('organizations/:organizationId/vehicles')
@UseGuards(OrganizationRolesGuard)
@Roles('ORGANIZATION_ADMIN')
export class VehiclesController {
  constructor(private readonly vehiclesService: VehiclesService) {}

  @Get()
  async list(
    @Param('organizationId') organizationId: string,
    @Query(new ZodValidationPipe(listVehiclesQuerySchema)) query: ListVehiclesQuery,
  ): Promise<PaginatedDto<VehicleDto>> {
    return this.vehiclesService.list(organizationId, query);
  }

  @Post()
  async create(
    @Param('organizationId') organizationId: string,
    @Body(new ZodValidationPipe(createVehicleSchema)) body: CreateVehicleRequest,
    @CurrentUser() user: AuthContext,
    @Req() req: Request,
  ): Promise<VehicleDto> {
    return this.vehiclesService.create(organizationId, body, {
      userId: user.userId,
      ipAddress: req.ip,
      requestId: req.id,
    });
  }

  @Get(':vehicleId')
  async getDetail(
    @Param('organizationId') organizationId: string,
    @Param('vehicleId') vehicleId: string,
  ): Promise<VehicleDetailDto> {
    return this.vehiclesService.getDetail(organizationId, vehicleId);
  }
}
