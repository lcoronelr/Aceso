import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { listAccessEventsQuerySchema, type ListAccessEventsQuery } from '@acceso/validation';
import type { AccessEventDto, CurrentVisitorDto, PaginatedDto } from '@acceso/types';
import { OrganizationRolesGuard } from '../common/guards/organization-roles.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { AccessService } from './access.service.js';

@Controller('organizations/:organizationId/access')
@UseGuards(OrganizationRolesGuard)
@Roles('ORGANIZATION_ADMIN')
export class AccessController {
  constructor(private readonly accessService: AccessService) {}

  @Get()
  async list(
    @Param('organizationId') organizationId: string,
    @Query(new ZodValidationPipe(listAccessEventsQuerySchema)) query: ListAccessEventsQuery,
  ): Promise<PaginatedDto<AccessEventDto>> {
    return this.accessService.list(organizationId, query);
  }

  @Get('current')
  async current(@Param('organizationId') organizationId: string): Promise<CurrentVisitorDto[]> {
    return this.accessService.currentVisitors(organizationId);
  }
}
