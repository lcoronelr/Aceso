import { Body, Controller, Get, Param, Patch, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import {
  listVisitorsQuerySchema,
  updateVisitorStatusSchema,
  type ListVisitorsQuery,
  type UpdateVisitorStatusRequest,
} from '@acceso/validation';
import type { PaginatedDto, VisitorDetailDto, VisitorDto } from '@acceso/types';
import { OrganizationRolesGuard } from '../common/guards/organization-roles.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import type { AuthContext } from '../auth/auth-context.js';
import { VisitorsService } from './visitors.service.js';

@Controller('organizations/:organizationId/visitors')
@UseGuards(OrganizationRolesGuard)
@Roles('ORGANIZATION_ADMIN')
export class VisitorsController {
  constructor(private readonly visitorsService: VisitorsService) {}

  @Get()
  async list(
    @Param('organizationId') organizationId: string,
    @Query(new ZodValidationPipe(listVisitorsQuerySchema)) query: ListVisitorsQuery,
  ): Promise<PaginatedDto<VisitorDto>> {
    return this.visitorsService.list(organizationId, query);
  }

  @Get(':visitorId')
  async getDetail(
    @Param('organizationId') organizationId: string,
    @Param('visitorId') visitorId: string,
  ): Promise<VisitorDetailDto> {
    return this.visitorsService.getDetail(organizationId, visitorId);
  }

  @Patch(':visitorId')
  async updateStatus(
    @Param('organizationId') organizationId: string,
    @Param('visitorId') visitorId: string,
    @Body(new ZodValidationPipe(updateVisitorStatusSchema)) body: UpdateVisitorStatusRequest,
    @CurrentUser() user: AuthContext,
    @Req() req: Request,
  ): Promise<VisitorDetailDto> {
    return this.visitorsService.updateStatus(organizationId, visitorId, body.status, {
      userId: user.userId,
      ipAddress: req.ip,
      requestId: req.id,
    });
  }
}
