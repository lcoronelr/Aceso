import { Body, Controller, Get, Param, Patch, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import {
  updateOrganizationPolicySchema,
  updateOrganizationSettingsSchema,
  type UpdateOrganizationPolicyRequest,
  type UpdateOrganizationSettingsRequest,
} from '@acceso/validation';
import type {
  AdminDashboardSummaryDto,
  OrganizationPolicyDto,
  OrganizationSettingsDto,
} from '@acceso/types';
import { OrganizationRolesGuard } from '../common/guards/organization-roles.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import type { AuthContext } from '../auth/auth-context.js';
import { OrganizationSettingsService } from './organization-settings.service.js';

@Controller('organizations/:organizationId')
@UseGuards(OrganizationRolesGuard)
@Roles('ORGANIZATION_ADMIN')
export class OrganizationSettingsController {
  constructor(private readonly settingsService: OrganizationSettingsService) {}

  @Get('dashboard')
  async getDashboard(
    @Param('organizationId') organizationId: string,
  ): Promise<AdminDashboardSummaryDto> {
    return this.settingsService.getDashboardSummary(organizationId);
  }

  @Get('settings')
  async getSettings(
    @Param('organizationId') organizationId: string,
  ): Promise<OrganizationSettingsDto> {
    return this.settingsService.getSettings(organizationId);
  }

  @Patch('settings')
  async updateSettings(
    @Param('organizationId') organizationId: string,
    @Body(new ZodValidationPipe(updateOrganizationSettingsSchema))
    body: UpdateOrganizationSettingsRequest,
    @CurrentUser() user: AuthContext,
    @Req() req: Request,
  ): Promise<OrganizationSettingsDto> {
    return this.settingsService.updateSettings(organizationId, body, {
      userId: user.userId,
      ipAddress: req.ip,
      requestId: req.id,
    });
  }

  @Get('policy')
  async getPolicy(@Param('organizationId') organizationId: string): Promise<OrganizationPolicyDto> {
    return this.settingsService.getPolicy(organizationId);
  }

  @Patch('policy')
  async updatePolicy(
    @Param('organizationId') organizationId: string,
    @Body(new ZodValidationPipe(updateOrganizationPolicySchema))
    body: UpdateOrganizationPolicyRequest,
    @CurrentUser() user: AuthContext,
    @Req() req: Request,
  ): Promise<OrganizationPolicyDto> {
    return this.settingsService.updatePolicy(organizationId, body, {
      userId: user.userId,
      ipAddress: req.ip,
      requestId: req.id,
    });
  }
}
