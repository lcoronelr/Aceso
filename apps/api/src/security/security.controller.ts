import { Controller, Get, Body, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import {
  confirmEntrySchema,
  listAccessEventsQuerySchema,
  manualEntrySchema,
  passLookupSchema,
  scanGateSchema,
  type ConfirmEntryRequest,
  type ListAccessEventsQuery,
  type ManualEntryRequest,
  type PassLookupRequest,
  type ScanGateRequest,
} from '@acceso/validation';
import type {
  AccessEventDto,
  EntryConfirmationResultDto,
  GateUnitOptionDto,
  PaginatedDto,
  PassLookupCandidateDto,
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

  @Get(':gateId/events')
  async events(
    @CurrentUser() user: AuthContext,
    @Param('gateId') gateId: string,
    @Query(new ZodValidationPipe(listAccessEventsQuerySchema)) query: ListAccessEventsQuery,
  ): Promise<PaginatedDto<AccessEventDto>> {
    return this.securityService.events(user.userId, gateId, query);
  }

  @Post(':gateId/scan')
  @UseGuards(RateLimitGuard)
  @RateLimit({ scope: 'security-scan', key: 'user', limit: 120, windowSeconds: 300 })
  async scan(
    @CurrentUser() user: AuthContext,
    @Param('gateId') gateId: string,
    @Body(new ZodValidationPipe(scanGateSchema)) body: ScanGateRequest,
  ): Promise<ScanResultDto> {
    return this.securityService.scan(user.userId, gateId, body.token);
  }

  @Post(':gateId/entries')
  @UseGuards(RateLimitGuard)
  @RateLimit({ scope: 'security-entry', key: 'user', limit: 60, windowSeconds: 300 })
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

  @Get(':gateId/units')
  async units(
    @CurrentUser() user: AuthContext,
    @Param('gateId') gateId: string,
  ): Promise<GateUnitOptionDto[]> {
    return this.securityService.gateUnits(user.userId, gateId);
  }

  /** No-QR fallback. Tighter than scanning: repeated searches are the enumeration risk. */
  @Post(':gateId/lookup')
  @UseGuards(RateLimitGuard)
  @RateLimit({ scope: 'security-lookup', key: 'user', limit: 20, windowSeconds: 300 })
  async lookup(
    @CurrentUser() user: AuthContext,
    @Param('gateId') gateId: string,
    @Body(new ZodValidationPipe(passLookupSchema)) body: PassLookupRequest,
    @Req() req: Request,
  ): Promise<PassLookupCandidateDto[]> {
    return this.securityService.lookupPasses(user.userId, gateId, body, {
      ipAddress: req.ip,
      requestId: req.id,
    });
  }

  @Post(':gateId/manual-entries')
  @UseGuards(RateLimitGuard)
  @RateLimit({ scope: 'security-entry', key: 'user', limit: 60, windowSeconds: 300 })
  async confirmManualEntry(
    @CurrentUser() user: AuthContext,
    @Param('gateId') gateId: string,
    @Body(new ZodValidationPipe(manualEntrySchema)) body: ManualEntryRequest,
    @Req() req: Request,
  ): Promise<EntryConfirmationResultDto> {
    return this.securityService.confirmManualEntry(user.userId, gateId, body, {
      ipAddress: req.ip,
      requestId: req.id,
    });
  }
}
