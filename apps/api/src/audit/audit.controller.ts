import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { listAuditEventsQuerySchema, type ListAuditEventsQuery } from '@acceso/validation';
import type { AuditEventDto, PaginatedDto } from '@acceso/types';
import { OrganizationRolesGuard } from '../common/guards/organization-roles.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { AuditService } from './audit.service.js';

/**
 * Organization-admin audit view (Phase 7). Deliberately a thin
 * pass-through to AuditService.list — see that method's doc comment for
 * why tenant scoping and platform-wide-event exclusion are structural,
 * not something this controller has to get right on its own.
 */
@Controller('organizations/:organizationId/audit')
@UseGuards(OrganizationRolesGuard)
@Roles('ORGANIZATION_ADMIN')
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  async list(
    @Param('organizationId') organizationId: string,
    @Query(new ZodValidationPipe(listAuditEventsQuerySchema)) query: ListAuditEventsQuery,
  ): Promise<PaginatedDto<AuditEventDto>> {
    return this.auditService.list(organizationId, query);
  }
}
