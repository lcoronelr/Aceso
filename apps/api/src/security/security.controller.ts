import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import {
  confirmEntrySchema,
  confirmExitSchema,
  scanGateSchema,
  type ConfirmEntryRequest,
  type ConfirmExitRequest,
  type ScanGateRequest,
} from '@acceso/validation';
import type {
  CurrentVisitorDto,
  EntryConfirmationResultDto,
  ExitConfirmationResultDto,
  ScanResultDto,
} from '@acceso/types';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { RateLimit } from '../common/decorators/rate-limit.decorator.js';
import { RateLimitGuard } from '../common/guards/rate-limit.guard.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import type { AuthContext } from '../auth/auth-context.js';
import { SecurityService } from './security.service.js';

/**
 * Guard-facing gate-security endpoints. Every route is authenticated
 * (JwtAuthGuard, global) but deliberately has no :organizationId or
 * :gateId-trusting shortcut — SecurityService derives both from a
 * server-side GuardGateAssignment lookup keyed only by (userId, gateId).
 * Rate limits are per-authenticated-guard (the default RateLimitGuard
 * key when request.authContext is set — see docs/security.md
 * "Rate limiting"), so many guards on the same residential/office
 * network never share one bucket.
 */
@Controller('security/gates')
export class SecurityController {
  constructor(private readonly securityService: SecurityService) {}

  @Get(':gateId/current-visitors')
  async currentVisitors(
    @CurrentUser() user: AuthContext,
    @Param('gateId') gateId: string,
  ): Promise<CurrentVisitorDto[]> {
    return this.securityService.currentVisitors(user.userId, gateId);
  }

  @Post(':gateId/scan')
  @UseGuards(RateLimitGuard)
  @RateLimit({ scope: 'security-scan', limit: 120, windowSeconds: 300 })
  async scan(
    @CurrentUser() user: AuthContext,
    @Param('gateId') gateId: string,
    @Body(new ZodValidationPipe(scanGateSchema)) body: ScanGateRequest,
  ): Promise<ScanResultDto> {
    return this.securityService.scan(user.userId, gateId, body.token);
  }

  @Post(':gateId/entries')
  @UseGuards(RateLimitGuard)
  @RateLimit({ scope: 'security-entry', limit: 60, windowSeconds: 300 })
  async confirmEntry(
    @CurrentUser() user: AuthContext,
    @Param('gateId') gateId: string,
    @Body(new ZodValidationPipe(confirmEntrySchema)) body: ConfirmEntryRequest,
    @Req() req: Request,
  ): Promise<EntryConfirmationResultDto> {
    return this.securityService.confirmEntry(user.userId, gateId, body, {
      ipAddress: req.ip,
      requestId: req.id,
    });
  }

  @Post(':gateId/exits')
  @UseGuards(RateLimitGuard)
  @RateLimit({ scope: 'security-exit', limit: 60, windowSeconds: 300 })
  async confirmExit(
    @CurrentUser() user: AuthContext,
    @Param('gateId') gateId: string,
    @Body(new ZodValidationPipe(confirmExitSchema)) body: ConfirmExitRequest,
    @Req() req: Request,
  ): Promise<ExitConfirmationResultDto> {
    return this.securityService.confirmExit(user.userId, gateId, body, {
      ipAddress: req.ip,
      requestId: req.id,
    });
  }
}
