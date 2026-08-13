import {
  Body,
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { assignResidentToUnitSchema, type AssignResidentToUnitRequest } from '@acceso/validation';
import type { ResidentMembershipDto } from '@acceso/types';
import { OrganizationRolesGuard } from '../common/guards/organization-roles.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import type { AuthContext } from '../auth/auth-context.js';
import { ResidentsService } from './residents.service.js';

@Controller('organizations/:organizationId/units/:unitId/residents')
@UseGuards(OrganizationRolesGuard)
@Roles('ORGANIZATION_ADMIN')
export class UnitResidentsController {
  constructor(private readonly residentsService: ResidentsService) {}

  @Post()
  async assign(
    @Param('organizationId') organizationId: string,
    @Param('unitId') unitId: string,
    @Body(new ZodValidationPipe(assignResidentToUnitSchema)) body: AssignResidentToUnitRequest,
    @CurrentUser() user: AuthContext,
    @Req() req: Request,
  ): Promise<ResidentMembershipDto> {
    return this.residentsService.assignToUnit(
      organizationId,
      unitId,
      body.membershipId,
      body.relationshipType,
      body.isPrimary ?? false,
      { userId: user.userId, ipAddress: req.ip, requestId: req.id },
    );
  }

  @Delete(':membershipId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @Param('organizationId') organizationId: string,
    @Param('unitId') unitId: string,
    @Param('membershipId') membershipId: string,
    @CurrentUser() user: AuthContext,
    @Req() req: Request,
  ): Promise<void> {
    await this.residentsService.removeFromUnit(organizationId, unitId, membershipId, {
      userId: user.userId,
      ipAddress: req.ip,
      requestId: req.id,
    });
  }
}
