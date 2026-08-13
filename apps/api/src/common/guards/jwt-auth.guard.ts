import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AccessTokenError, verifyAccessToken } from '@acceso/security';
import type { Env } from '@acceso/config';
import { ENV } from '../../config/env.module.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { SessionRevokedException, UnauthenticatedException } from '../exceptions/app-exception.js';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import type { AuthContext } from '../../auth/auth-context.js';

/**
 * Global authentication guard. Every route requires a valid, non-revoked
 * session unless explicitly marked @Public().
 *
 * Deliberately re-checks the Session row in the database on every request
 * rather than trusting the JWT's signature/expiry alone: a JWT cannot be
 * invalidated before it naturally expires, so logout / reuse-triggered
 * revocation would otherwise not take effect until the token's 15-minute
 * lifetime ran out. See docs/security.md.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const token = this.extractToken(request);
    if (!token) {
      throw new UnauthenticatedException();
    }

    let payload;
    try {
      payload = verifyAccessToken(token, this.env.SESSION_SECRET);
    } catch (error) {
      if (error instanceof AccessTokenError) {
        throw new UnauthenticatedException('Invalid or expired access token.');
      }
      throw error;
    }

    const session = await this.prisma.session.findUnique({
      where: { id: payload.sid },
      include: { user: true },
    });

    if (
      !session ||
      session.revokedAt !== null ||
      session.expiresAt.getTime() < Date.now() ||
      session.userId !== payload.sub
    ) {
      throw new SessionRevokedException();
    }

    if (session.user.status === 'DISABLED') {
      throw new SessionRevokedException();
    }

    const authContext: AuthContext = {
      userId: session.user.id,
      sessionId: session.id,
      email: session.user.email,
      platformRole: session.user.platformRole,
    };
    request.authContext = authContext;

    return true;
  }

  private extractToken(request: Request): string | null {
    const header = request.header('authorization');
    if (!header?.startsWith('Bearer ')) {
      return null;
    }
    const token = header.slice('Bearer '.length).trim();
    return token.length > 0 ? token : null;
  }
}
