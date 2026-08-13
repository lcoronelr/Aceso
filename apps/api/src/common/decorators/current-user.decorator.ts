import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { AuthContext } from '../../auth/auth-context.js';

/**
 * Extracts the AuthContext that JwtAuthGuard attached to the request.
 * Only usable on routes behind JwtAuthGuard (i.e. not @Public()).
 */
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthContext => {
    const request = ctx.switchToHttp().getRequest<Request>();
    if (!request.authContext) {
      throw new Error('CurrentUser() used on a route without JwtAuthGuard');
    }
    return request.authContext;
  },
);
