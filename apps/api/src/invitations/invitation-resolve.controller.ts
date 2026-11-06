import { Controller, Get, HttpCode, HttpStatus, Param, UseGuards } from '@nestjs/common';
import type { TokenResolveResponseDto } from '@acceso/types';
import { Public } from '../common/decorators/public.decorator.js';
import { RateLimit } from '../common/decorators/rate-limit.decorator.js';
import { RateLimitGuard } from '../common/guards/rate-limit.guard.js';
import { InvitationsService } from './invitations.service.js';

/**
 * Public, token-authenticated invitation lookup — the foundation Phase 5
 * builds visitor registration on top of. No account, no Authorization
 * header: possession of the opaque token in the URL is the credential.
 * Separate controller (distinct base path) from InvitationsController so
 * the resident-facing /me/invitations routes stay behind the global
 * JwtAuthGuard by default and this one has to opt out explicitly.
 */
@Controller('invitations')
export class InvitationResolveController {
  constructor(private readonly invitationsService: InvitationsService) {}

  @Public()
  @UseGuards(RateLimitGuard)
  @RateLimit({ scope: 'invitation-resolve', key: 'ip', limit: 30, windowSeconds: 300 })
  @Get('resolve/:token')
  @HttpCode(HttpStatus.OK)
  async resolve(@Param('token') token: string): Promise<TokenResolveResponseDto> {
    return this.invitationsService.resolveToken(token);
  }
}
