import { Body, Controller, Param, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { registerVisitorSchema, type RegisterVisitorRequest } from '@acceso/validation';
import type { RegisterVisitorResponseDto } from '@acceso/types';
import { Public } from '../common/decorators/public.decorator.js';
import { RateLimit } from '../common/decorators/rate-limit.decorator.js';
import { RateLimitGuard } from '../common/guards/rate-limit.guard.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { VisitorRegistrationService } from './visitor-registration.service.js';

/**
 * Public, invitation-token-authenticated visitor registration. Lives
 * under the same `/invitations` base path as InvitationResolveController
 * (a different controller, different module) — no route collision since
 * the method+path pairs never overlap. See docs/api.md.
 */
@Controller('invitations')
export class VisitorRegistrationController {
  constructor(private readonly visitorRegistrationService: VisitorRegistrationService) {}

  @Public()
  @UseGuards(RateLimitGuard)
  @RateLimit({ scope: 'visitor-registration', key: 'ip', limit: 10, windowSeconds: 300 })
  @Post(':token/register')
  async register(
    @Param('token') token: string,
    @Body(new ZodValidationPipe(registerVisitorSchema)) body: RegisterVisitorRequest,
    @Req() req: Request,
  ): Promise<RegisterVisitorResponseDto> {
    return this.visitorRegistrationService.register(token, body, {
      ipAddress: req.ip,
      userAgent: req.header('user-agent'),
      requestId: req.id,
    });
  }
}
