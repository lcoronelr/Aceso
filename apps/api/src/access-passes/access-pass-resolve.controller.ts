import { Controller, Get, HttpCode, HttpStatus, Param, UseGuards } from '@nestjs/common';
import type { PassResolveResponseDto } from '@acceso/types';
import { Public } from '../common/decorators/public.decorator.js';
import { RateLimit } from '../common/decorators/rate-limit.decorator.js';
import { RateLimitGuard } from '../common/guards/rate-limit.guard.js';
import { AccessPassesService } from './access-passes.service.js';

/**
 * Public, token-authenticated access-pass lookup — this is what Phase 6's
 * gate scanner and any visitor "view my pass" page resolve against. No
 * account, no Authorization header: possession of the opaque pass token
 * (from the QR/URL) is the credential. Same shape and same rate-limit
 * scope pattern as InvitationResolveController.
 */
@Controller('access-passes')
export class AccessPassResolveController {
  constructor(private readonly accessPassesService: AccessPassesService) {}

  @Public()
  @UseGuards(RateLimitGuard)
  @RateLimit({ scope: 'access-pass-resolve', key: 'ip', limit: 30, windowSeconds: 300 })
  @Get('resolve/:token')
  @HttpCode(HttpStatus.OK)
  async resolve(@Param('token') token: string): Promise<PassResolveResponseDto> {
    return this.accessPassesService.resolveToken(token);
  }
}
