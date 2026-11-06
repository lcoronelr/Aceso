import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { RateLimiterService } from '../../redis/rate-limiter.service.js';
import { AuthRateLimitedException } from '../exceptions/app-exception.js';
import {
  RATE_LIMIT_KEY,
  type RateLimitKeyStrategy,
  type RateLimitOptions,
} from '../decorators/rate-limit.decorator.js';

/**
 * Fixed-window rate limiter backed by Redis (see RateLimiterService for
 * the atomic INCR+EXPIRE). Every @RateLimit declares its key strategy
 * explicitly (see RateLimitKeyStrategy): an implicit fallback to a body
 * field once let callers rotate an `email` value to mint fresh buckets on
 * IP-limited public routes.
 *
 * `request.ip` is only the real client address when CLIENT_IP_HEADER or
 * TRUST_PROXY matches the deployment's proxy chain — see
 * apps/api/src/http-setup.ts.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly limiter: RateLimiterService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const limits = this.reflector.getAllAndOverride<RateLimitOptions[] | undefined>(
      RATE_LIMIT_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!limits?.length) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    for (const options of limits) {
      const key = rateLimitKey(options.scope, options.key, request);
      const result = await this.limiter.consume(key, options.limit, options.windowSeconds);
      if (!result.allowed) {
        throw new AuthRateLimitedException(result.retryAfterSeconds);
      }
    }
    return true;
  }
}

export function rateLimitKey(
  scope: string,
  strategy: RateLimitKeyStrategy,
  request: Pick<Request, 'ip' | 'body' | 'authContext'>,
): string {
  const ip = request.ip ?? 'unknown';
  const secondary =
    strategy === 'user'
      ? (request.authContext?.userId ?? '-')
      : strategy === 'email'
        ? normalizedEmail(request.body)
        : '-';
  return `ratelimit:${scope}:${ip}:${secondary}`;
}

function normalizedEmail(body: unknown): string {
  if (body && typeof body === 'object' && 'email' in body && typeof body.email === 'string') {
    // Bounded: the key is caller-controlled and must stay small.
    return body.email.trim().toLowerCase().slice(0, 254) || '-';
  }
  return '-';
}
