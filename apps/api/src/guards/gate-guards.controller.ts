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
import { assignGuardToGateSchema, type AssignGuardToGateRequest } from '@acceso/validation';
import type { GuardMembershipDto } from '@acceso/types';
import { OrganizationRolesGuard } from '../common/guards/organization-roles.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import type { AuthContext } from '../auth/auth-context.js';
import { GuardsService } from './guards.service.js';

@Controller('organizations/:organizationId/gates/:gateId/guards')
@UseGuards(OrganizationRolesGuard)
@Roles('ORGANIZATION_ADMIN')
export class GateGuardsController {
  constructor(private readonly guardsService: GuardsService) {}

  @Post()
  async assign(
    @Param('organizationId') organizationId: string,
    @Param('gateId') gateId: string,
    @Body(new ZodValidationPipe(assignGuardToGateSchema)) body: AssignGuardToGateRequest,
    @CurrentUser() user: AuthContext,
    @Req() req: Request,
  ): Promise<GuardMembershipDto> {
    return this.guardsService.assignToGate(organizationId, gateId, body.membershipId, {
      userId: user.userId,
      ipAddress: req.ip,
      requestId: req.id,
    });
  }

  @Delete(':membershipId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @Param('organizationId') organizationId: string,
    @Param('gateId') gateId: string,
    @Param('membershipId') membershipId: string,
    @CurrentUser() user: AuthContext,
    @Req() req: Request,
  ): Promise<void> {
    await this.guardsService.removeFromGate(organizationId, gateId, membershipId, {
      userId: user.userId,
      ipAddress: req.ip,
      requestId: req.id,
    });
  }
}
