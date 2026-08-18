import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { Env } from '@acceso/config';
import { ENV } from '../../config/env.module.js';
import { OriginMismatchException } from '../exceptions/app-exception.js';
import { REQUIRE_TRUSTED_ORIGIN_KEY } from '../decorators/require-trusted-origin.decorator.js';
import { getAllowedOrigins } from '../allowed-origins.js';

/**
 * CSRF defense for cookie-authenticated mutating routes: rejects the
 * request unless its Origin (falling back to Referer) is one of the same
 * origins main.ts's CORS config trusts (APP_URL plus
 * ADDITIONAL_CORS_ORIGINS — e.g. a second dev origin for LAN/phone
 * testing, see docs/local-phone-testing.md). Originally designed as
 * defense in depth alongside the refresh cookie's SameSite attribute —
 * that cookie is SameSite=Strict locally but SameSite=None in any real
 * deployment (see docs/security.md "Cookies"), since the web app and API
 * are genuinely cross-site there. This guard is the *sole* practical CSRF
 * defense in that topology, not a backstop — treat it accordingly.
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

    if (!origin || !this.trustedOrigins().includes(origin)) {
      throw new OriginMismatchException();
    }

    return true;
  }

  private trustedOrigins(): string[] {
    return getAllowedOrigins(this.env).map((origin) => new URL(origin).origin);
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
