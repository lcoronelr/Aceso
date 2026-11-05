import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { RateLimiterService } from '../../redis/rate-limiter.service.js';
import { AuthRateLimitedException } from '../exceptions/app-exception.js';
import { RATE_LIMIT_KEY, type RateLimitOptions } from '../decorators/rate-limit.decorator.js';

/**
 * Fixed-window rate limiter backed by Redis (see RateLimiterService for
 * the atomic INCR+EXPIRE).
 *
 * Keyed by client IP plus a secondary key so brute force against one
 * account from many IPs and a spray across many accounts from one IP are
 * both bounded independently. The secondary key is, in priority order:
 * the authenticated user's id (routes behind JwtAuthGuard — it runs
 * first as a global guard, so request.authContext is already populated
 * here), else a normalized `email` request-body field (the public
 * login/activate routes, which have no authenticated user yet).
 * Falling back to bare IP for an authenticated route would let every
 * user behind the same NAT/IP share one bucket — wrong for something
 * like invitation creation, where the limit is meant to bound one
 * resident's behavior, not an entire office/apartment building's.
 *
 * `request.ip` is only the real client address when TRUST_PROXY matches
 * the deployment's proxy chain — see apps/api/src/http-setup.ts.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly limiter: RateLimiterService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const options = this.reflector.getAllAndOverride<RateLimitOptions | undefined>(RATE_LIMIT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!options) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const ip = request.ip ?? 'unknown';
    const secondaryKey = request.authContext?.userId ?? this.normalizedEmail(request.body);
    const key = `ratelimit:${options.scope}:${ip}:${secondaryKey}`;

    const result = await this.limiter.consume(key, options.limit, options.windowSeconds);
    if (!result.allowed) {
      throw new AuthRateLimitedException(result.retryAfterSeconds);
    }

    return true;
  }

  private normalizedEmail(body: unknown): string {
    if (body && typeof body === 'object' && 'email' in body && typeof body.email === 'string') {
      return body.email.trim().toLowerCase();
    }
    return '-';
  }
}
