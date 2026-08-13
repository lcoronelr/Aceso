import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type Redis from 'ioredis';
import { REDIS_CLIENT } from '../../redis/redis.module.js';
import { AuthRateLimitedException } from '../exceptions/app-exception.js';
import { RATE_LIMIT_KEY, type RateLimitOptions } from '../decorators/rate-limit.decorator.js';

/**
 * Fixed-window rate limiter backed by Redis (INCR + EXPIRE).
 *
 * Keyed by client IP plus a secondary key so brute force against one
 * account from many IPs and a spray across many accounts from one IP are
 * both bounded independently. The secondary key is, in priority order:
 * the authenticated user's id (routes behind JwtAuthGuard — it runs
 * first as a global guard, so request.authContext is already populated
 * here), else a normalized `email` request-body field (the public
 * login/refresh/activate routes, which have no authenticated user yet).
 * Falling back to bare IP for an authenticated route would let every
 * user behind the same NAT/IP share one bucket — wrong for something
 * like invitation creation, where the limit is meant to bound one
 * resident's behavior, not an entire office/apartment building's.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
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

    const count = await this.redis.incr(key);
    if (count === 1) {
      await this.redis.expire(key, options.windowSeconds);
    }

    if (count > options.limit) {
      throw new AuthRateLimitedException();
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
