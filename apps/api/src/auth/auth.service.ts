import { Inject, Injectable } from '@nestjs/common';
import {
  generateSecureToken,
  getDummyPasswordHash,
  hashPassword,
  hashToken,
  signAccessToken,
  verifyPassword,
} from '@acceso/security';
import type { AuthenticatedUserDto } from '@acceso/types';
import type { Env } from '@acceso/config';
import { ENV } from '../config/env.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import {
  AccountDisabledException,
  ActivationTokenInvalidException,
  InvalidCredentialsException,
  RefreshTokenInvalidException,
  RefreshTokenReuseException,
} from '../common/exceptions/app-exception.js';

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface RequestContext {
  ipAddress?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
}

export interface IssuedTokens {
  accessToken: string;
  accessTokenExpiresInSeconds: number;
  refreshToken: string;
  refreshTokenExpiresAt: Date;
  sessionId: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: Env,
    private readonly audit: AuditService,
  ) {}

  async login(
    email: string,
    password: string,
    context: RequestContext,
  ): Promise<{ tokens: IssuedTokens; user: AuthenticatedUserDto }> {
    const user = await this.prisma.user.findUnique({ where: { email } });

    if (!user) {
      // Run a real argon2 verification even for an unknown email so the
      // response timing doesn't reveal whether the address is registered.
      await verifyPassword(await getDummyPasswordHash(), password);
      await this.audit.record({
        actorType: 'SYSTEM',
        action: 'LOGIN_FAILURE',
        metadata: { email, reason: 'no_such_user' },
        ipAddress: context.ipAddress,
        requestId: context.requestId,
      });
      throw new InvalidCredentialsException();
    }

    // An admin-provisioned account that hasn't completed activation yet
    // (see ActivationToken) has no password to check against. Reject with
    // the same generic error as a wrong password — the account's
    // activation state is not something a login attempt should reveal.
    const passwordValid = user.passwordHash
      ? await verifyPassword(user.passwordHash, password)
      : await verifyPassword(await getDummyPasswordHash(), password).then(() => false);
    if (!passwordValid) {
      await this.audit.record({
        actorType: 'USER',
        actorId: user.id,
        action: 'LOGIN_FAILURE',
        metadata: { reason: user.passwordHash ? 'bad_password' : 'not_activated' },
        ipAddress: context.ipAddress,
        requestId: context.requestId,
      });
      throw new InvalidCredentialsException();
    }

    if (user.status === 'DISABLED') {
      await this.audit.record({
        actorType: 'USER',
        actorId: user.id,
        action: 'LOGIN_FAILURE',
        metadata: { reason: 'account_disabled' },
        ipAddress: context.ipAddress,
        requestId: context.requestId,
      });
      throw new AccountDisabledException();
    }

    const tokens = await this.issueSession(user.id, context);

    await this.audit.record({
      actorType: 'USER',
      actorId: user.id,
      action: 'LOGIN_SUCCESS',
      targetType: 'Session',
      targetId: tokens.sessionId,
      ipAddress: context.ipAddress,
      requestId: context.requestId,
    });

    return { tokens, user: await this.getAuthenticatedUser(user.id) };
  }

  async refresh(rawRefreshToken: string, context: RequestContext): Promise<IssuedTokens> {
    const tokenHash = hashToken(rawRefreshToken);
    const existing = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { session: true },
    });

    if (
      !existing ||
      existing.session.revokedAt !== null ||
      existing.expiresAt.getTime() < Date.now()
    ) {
      throw new RefreshTokenInvalidException();
    }

    // Atomic claim: succeeds only if this exact token had not already been
    // rotated away. If it had, either a legitimate later refresh already
    // happened (this is a stale client retry) or the token was stolen and
    // is being replayed — either way we cannot tell them apart, so the
    // safe response is to treat it as theft and kill the whole session.
    const claim = await this.prisma.refreshToken.updateMany({
      where: { id: existing.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    if (claim.count === 0) {
      await this.revokeSession(existing.sessionId);
      await this.audit.record({
        actorType: 'USER',
        actorId: existing.userId,
        action: 'REFRESH_TOKEN_REUSE_DETECTED',
        targetType: 'Session',
        targetId: existing.sessionId,
        ipAddress: context.ipAddress,
        requestId: context.requestId,
      });
      throw new RefreshTokenReuseException();
    }

    const rawToken = generateSecureToken();
    await this.prisma.refreshToken.create({
      data: {
        sessionId: existing.sessionId,
        userId: existing.userId,
        tokenHash: hashToken(rawToken),
        expiresAt: existing.session.expiresAt,
      },
    });

    const accessToken = signAccessToken(
      { sub: existing.userId, sid: existing.sessionId },
      this.env.SESSION_SECRET,
      ACCESS_TOKEN_TTL_SECONDS,
    );

    return {
      accessToken,
      accessTokenExpiresInSeconds: ACCESS_TOKEN_TTL_SECONDS,
      refreshToken: rawToken,
      refreshTokenExpiresAt: existing.session.expiresAt,
      sessionId: existing.sessionId,
    };
  }

  async logout(sessionId: string, userId: string, context: RequestContext): Promise<void> {
    await this.revokeSession(sessionId);
    await this.audit.record({
      actorType: 'USER',
      actorId: userId,
      action: 'LOGOUT',
      targetType: 'Session',
      targetId: sessionId,
      ipAddress: context.ipAddress,
      requestId: context.requestId,
    });
  }

  async logoutAllSessions(userId: string, context: RequestContext): Promise<void> {
    const active = await this.prisma.session.findMany({
      where: { userId, revokedAt: null },
      select: { id: true },
    });

    await this.prisma.$transaction([
      this.prisma.session.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
      this.prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    await this.audit.record({
      actorType: 'USER',
      actorId: userId,
      action: 'LOGOUT_ALL_SESSIONS',
      metadata: { sessionCount: active.length },
      ipAddress: context.ipAddress,
      requestId: context.requestId,
    });
  }

  /**
   * Completes admin-provisioned onboarding: sets a password for a User
   * created with passwordHash=null (see ProvisioningService). Claiming the
   * token is atomic (updateMany on usedAt: null) so two concurrent
   * activation attempts with the same token can't both succeed — the same
   * race-safety pattern as refresh-token rotation.
   */
  async activate(rawToken: string, newPassword: string, context: RequestContext): Promise<void> {
    const tokenHash = hashToken(rawToken);
    const activation = await this.prisma.activationToken.findUnique({ where: { tokenHash } });

    if (!activation || activation.expiresAt.getTime() < Date.now()) {
      throw new ActivationTokenInvalidException();
    }

    const claim = await this.prisma.activationToken.updateMany({
      where: { id: activation.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (claim.count === 0) {
      throw new ActivationTokenInvalidException();
    }

    const passwordHash = await hashPassword(newPassword);
    await this.prisma.user.update({ where: { id: activation.userId }, data: { passwordHash } });

    await this.audit.record({
      actorType: 'USER',
      actorId: activation.userId,
      action: 'USER_ACTIVATED',
      targetType: 'User',
      targetId: activation.userId,
      ipAddress: context.ipAddress,
      requestId: context.requestId,
    });
  }

  async getAuthenticatedUser(userId: string): Promise<AuthenticatedUserDto> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: {
        memberships: {
          where: { status: 'ACTIVE' },
          include: { organization: true },
        },
      },
    });

    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      platformRole: user.platformRole,
      memberships: user.memberships.map((membership) => ({
        organizationId: membership.organizationId,
        organizationName: membership.organization.name,
        role: membership.role,
      })),
    };
  }

  private async issueSession(userId: string, context: RequestContext): Promise<IssuedTokens> {
    const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);
    const session = await this.prisma.session.create({
      data: {
        userId,
        expiresAt,
        ipAddress: context.ipAddress ?? null,
        userAgent: context.userAgent ?? null,
      },
    });

    const rawToken = generateSecureToken();
    await this.prisma.refreshToken.create({
      data: {
        sessionId: session.id,
        userId,
        tokenHash: hashToken(rawToken),
        expiresAt,
      },
    });

    const accessToken = signAccessToken(
      { sub: userId, sid: session.id },
      this.env.SESSION_SECRET,
      ACCESS_TOKEN_TTL_SECONDS,
    );

    return {
      accessToken,
      accessTokenExpiresInSeconds: ACCESS_TOKEN_TTL_SECONDS,
      refreshToken: rawToken,
      refreshTokenExpiresAt: expiresAt,
      sessionId: session.id,
    };
  }

  private async revokeSession(sessionId: string): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.session.update({ where: { id: sessionId }, data: { revokedAt: new Date() } }),
      this.prisma.refreshToken.updateMany({
        where: { sessionId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
  }
}
