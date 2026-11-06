import { Body, Controller, Get, Inject, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Env } from '@acceso/config';
import { ENV } from '../config/env.module.js';
import type { Request } from 'express';
import {
  createOrganizationSchema,
  inviteAdministratorSchema,
  type InviteAdministratorRequest,
  listAccessEventsQuerySchema,
  listUnitsQuerySchema,
  pilotMetricsQuerySchema,
  type CreateOrganizationRequest,
  type PilotMetricsQuery,
  type ListAccessEventsQuery,
  type ListUnitsQuery,
} from '@acceso/validation';
import type {
  AccessEventDto,
  AdminDashboardSummaryDto,
  CreateOrganizationResponseDto,
  CurrentVisitorDto,
  PaginatedDto,
  PilotMetricsDto,
  PlatformOrganizationSummaryDto,
  UnitDto,
} from '@acceso/types';
import { PilotMetricsService } from './pilot-metrics.service.js';
import { RateLimit } from '../common/decorators/rate-limit.decorator.js';
import { RateLimitGuard } from '../common/guards/rate-limit.guard.js';
import { PlatformSuperAdminGuard } from '../common/guards/platform-super-admin.guard.js';
import { RequirePlatformSuperAdmin } from '../common/decorators/platform-super-admin.decorator.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import type { AuthContext } from '../auth/auth-context.js';
import { OrganizationSettingsService } from '../organizations/organization-settings.service.js';
import { UnitsService } from '../units/units.service.js';
import { AccessService } from '../access/access.service.js';
import { PlatformService } from './platform.service.js';

/**
 * Mostly read-only, cross-tenant oversight for the platform super admin —
 * every organization, every house, every person, across the whole
 * platform. Deliberately a SEPARATE route family from
 * `/organizations/:organizationId/...` rather than a bypass injected into
 * OrganizationRolesGuard: see RequirePlatformSuperAdmin's doc comment and
 * phase3-authorization.e2e-spec.ts's "does not silently bypass tenant/role
 * checks" test, which this route family is designed to coexist with, not
 * weaken. Every GET here is a thin delegation to an existing,
 * already-tenant-scoped service — no duplicated business logic. The one
 * write, POST (org onboarding), stays scoped to creating the org shell +
 * its first admin — this board still never reaches into managing an
 * individual condo's units/gates/residents.
 */
@Controller('platform/organizations')
@UseGuards(PlatformSuperAdminGuard)
@RequirePlatformSuperAdmin()
export class PlatformController {
  constructor(
    private readonly platformService: PlatformService,
    @Inject(ENV) private readonly env: Env,
    private readonly organizationSettingsService: OrganizationSettingsService,
    private readonly unitsService: UnitsService,
    private readonly accessService: AccessService,
    private readonly pilotMetrics: PilotMetricsService,
  ) {}

  @Get()
  async listOrganizations(): Promise<PlatformOrganizationSummaryDto[]> {
    return this.platformService.listOrganizations();
  }

  @Get('email-status')
  emailStatus() {
    return {
      mode: this.env.EMAIL_PROVIDER === 'resend' ? 'RESEND' : 'DEVELOPMENT',
      sender: this.env.EMAIL_FROM || null,
    };
  }

  @Post()
  @UseGuards(RateLimitGuard)
  @RateLimit({ scope: 'organization-create', key: 'user', limit: 10, windowSeconds: 300 })
  async createOrganization(
    @Body(new ZodValidationPipe(createOrganizationSchema)) body: CreateOrganizationRequest,
    @CurrentUser() user: AuthContext,
    @Req() req: Request,
  ): Promise<CreateOrganizationResponseDto> {
    return this.platformService.createOrganization(body, {
      userId: user.userId,
      ipAddress: req.ip,
      requestId: req.id,
    });
  }

  @Get(':organizationId/administrators')
  listAdministrators(@Param('organizationId') organizationId: string) {
    return this.platformService.listAdminInvitations(organizationId);
  }

  @Post(':organizationId/administrators')
  @UseGuards(RateLimitGuard)
  @RateLimit({ scope: 'admin-invitation-create', key: 'user', limit: 10, windowSeconds: 300 })
  inviteAdministrator(
    @Param('organizationId') organizationId: string,
    @Body(new ZodValidationPipe(inviteAdministratorSchema)) body: InviteAdministratorRequest,
    @CurrentUser() user: AuthContext,
  ) {
    return this.platformService.inviteAdministrator(organizationId, body, user.userId);
  }

  @Post(':organizationId/administrators/:membershipId/resend')
  @UseGuards(RateLimitGuard)
  @RateLimit({ scope: 'admin-invitation-resend', key: 'user', limit: 10, windowSeconds: 300 })
  resendAdministrator(
    @Param('organizationId') organizationId: string,
    @Param('membershipId') membershipId: string,
    @CurrentUser() user: AuthContext,
  ) {
    return this.platformService.manageAdminInvitation(
      organizationId,
      membershipId,
      'resend',
      user.userId,
    );
  }

  @Post(':organizationId/administrators/:membershipId/revoke')
  revokeAdministrator(
    @Param('organizationId') organizationId: string,
    @Param('membershipId') membershipId: string,
    @CurrentUser() user: AuthContext,
  ) {
    return this.platformService.manageAdminInvitation(
      organizationId,
      membershipId,
      'revoke',
      user.userId,
    );
  }

  @Get(':organizationId/dashboard')
  async dashboard(
    @Param('organizationId') organizationId: string,
  ): Promise<AdminDashboardSummaryDto> {
    return this.organizationSettingsService.getDashboardSummary(organizationId);
  }

  /** Aggregate pilot measurements (counts only); see docs/operations.md. */
  @Get(':organizationId/metrics')
  async metrics(
    @Param('organizationId') organizationId: string,
    @Query(new ZodValidationPipe(pilotMetricsQuerySchema)) query: PilotMetricsQuery,
  ): Promise<PilotMetricsDto> {
    return this.pilotMetrics.forOrganization(organizationId, query.days);
  }

  @Get(':organizationId/units')
  async units(
    @Param('organizationId') organizationId: string,
    @Query(new ZodValidationPipe(listUnitsQuerySchema)) query: ListUnitsQuery,
  ): Promise<PaginatedDto<UnitDto>> {
    return this.unitsService.list(organizationId, query);
  }

  @Get(':organizationId/access')
  async access(
    @Param('organizationId') organizationId: string,
    @Query(new ZodValidationPipe(listAccessEventsQuerySchema)) query: ListAccessEventsQuery,
  ): Promise<PaginatedDto<AccessEventDto>> {
    return this.accessService.list(organizationId, query);
  }

  @Get(':organizationId/access/current')
  async currentVisitors(
    @Param('organizationId') organizationId: string,
  ): Promise<CurrentVisitorDto[]> {
    return this.accessService.currentVisitors(organizationId);
  }
}
