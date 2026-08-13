import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { Env } from '@acceso/config';
import { ENV } from '../../config/env.module.js';
import { OriginMismatchException } from '../exceptions/app-exception.js';
import { REQUIRE_TRUSTED_ORIGIN_KEY } from '../decorators/require-trusted-origin.decorator.js';

/**
 * Lightweight CSRF defense for cookie-authenticated mutating routes:
 * rejects the request unless its Origin (falling back to Referer) matches
 * the configured APP_URL. Combined with the refresh cookie's
 * SameSite=Strict attribute, this is defense in depth — SameSite alone
 * already blocks the cookie from being sent cross-site in most browsers,
 * this guard covers the remainder and makes the intent explicit/testable.
 */
@Injectable()
export class OriginCheckGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(ENV) private readonly env: Env,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<boolean>(REQUIRE_TRUSTED_ORIGIN_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const origin = request.header('origin') ?? this.originFromReferer(request.header('referer'));

    if (!origin || origin !== this.trustedOrigin()) {
      throw new OriginMismatchException();
    }

    return true;
  }

  private trustedOrigin(): string {
    return new URL(this.env.APP_URL).origin;
  }

  private originFromReferer(referer: string | undefined): string | undefined {
    if (!referer) {
      return undefined;
    }
    try {
      return new URL(referer).origin;
    } catch {
      return undefined;
    }
  }
}
