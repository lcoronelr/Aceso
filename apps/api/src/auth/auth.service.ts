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
import { TERMS_OF_SERVICE_VERSION } from '@acceso/validation';
import type { Env } from '@acceso/config';
import { ENV } from '../config/env.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { RateLimiterService } from '../redis/rate-limiter.service.js';
import {
  AccountDisabledException,
  ActivationTokenInvalidException,
  AuthRateLimitedException,
  InvalidCredentialsException,
  RefreshTokenInvalidException,
  RefreshTokenReuseException,
} from '../common/exceptions/app-exception.js';

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Refresh is called on every full page load, so many legitimate users
 * behind one NAT/carrier-grade-NAT address must never share a small
 * bucket. Valid refreshes are bounded per server-side session id (never
 * a caller-chosen value); presented-but-invalid tokens per IP; and every
 * request by a coarse per-IP flood ceiling (RateLimitGuard on the route).
 * A request with no refresh cookie costs no lookup and only counts toward
 * the ceiling. See docs/security.md "Refresh rate limiting."
 */
export const REFRESH_LIMITS = {
  perIp: { limit: 600, windowSeconds: 300 },
  perSession: { limit: 30, windowSeconds: 300 },
  invalidPerIp: { limit: 30, windowSeconds: 300 },
} as const;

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
    private readonly limiter: RateLimiterService,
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
      await this.countInvalidRefresh(context);
      throw new RefreshTokenInvalidException();
    }

    // Checked before the claim below, so a rate-limited request never
    // rotates (and thereby burns) the token: the same cookie keeps working
    // once the window resets.
    const sessionLimit = await this.limiter.consume(
      `ratelimit:refresh-session:${existing.sessionId}`,
      REFRESH_LIMITS.perSession.limit,
      REFRESH_LIMITS.perSession.windowSeconds,
    );
    if (!sessionLimit.allowed) {
      throw new AuthRateLimitedException(sessionLimit.retryAfterSeconds);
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
      await this.countInvalidRefresh(context);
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

  async inspectInvitation(rawToken: string) {
    const token = await this.prisma.activationToken.findUnique({
      where: { tokenHash: hashToken(rawToken) },
      include: { user: true, membership: { include: { organization: true } } },
    });
    if (
      !token ||
      token.usedAt ||
      token.revokedAt ||
      token.expiresAt <= new Date() ||
      token.user.status !== 'ACTIVE' ||
      !token.membership ||
      token.membership.userId !== token.userId ||
      (token.membership.role !== 'ORGANIZATION_ADMIN' &&
        (token.membership.status !== 'ACTIVE' || token.user.passwordHash))
    )
      throw new ActivationTokenInvalidException();
    return {
      organizationId: token.membership.organizationId,
      organizationName: token.membership.organization.name,
      email: token.user.email,
      requiresPassword: !token.user.passwordHash,
    };
  }

  async activate(rawToken: string, newPassword: string, context: RequestContext): Promise<void> {
    await this.inspectInvitation(rawToken);
    const passwordHash = await hashPassword(newPassword);
    await this.consumeInvitation(rawToken, context, { passwordHash });
  }

  async acceptInvitation(rawToken: string, userId: string, context: RequestContext): Promise<void> {
    await this.consumeInvitation(rawToken, context, { userId });
  }

  private async consumeInvitation(
    rawToken: string,
    context: RequestContext,
    action: { passwordHash?: string; userId?: string },
  ): Promise<void> {
    const tokenHash = hashToken(rawToken);
    const initial = await this.prisma.activationToken.findUnique({ where: { tokenHash } });
    if (!initial) throw new ActivationTokenInvalidException();
    const result = await this.prisma.$transaction(async (tx) => {
      // Shared lock order with resend/revoke: serialize all changes to this identity.
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${initial.userId} FOR UPDATE`;
      if (initial.membershipId)
        await tx.$queryRaw`SELECT id FROM organization_memberships WHERE id = ${initial.membershipId} FOR UPDATE`;
      const token = await tx.activationToken.findUnique({
        where: { tokenHash },
        include: { user: true, membership: true },
      });
      if (
        !token ||
        token.usedAt ||
        token.revokedAt ||
        token.expiresAt <= new Date() ||
        token.user.status !== 'ACTIVE' ||
        !token.membership ||
        token.membership.userId !== token.userId
      )
        throw new ActivationTokenInvalidException();
      if (token.membership.role !== 'ORGANIZATION_ADMIN' && token.membership.status !== 'ACTIVE')
        throw new ActivationTokenInvalidException();
      if (action.passwordHash) {
        const claimed = await tx.user.updateMany({
          where: { id: token.userId, passwordHash: null, status: 'ACTIVE' },
          data: { passwordHash: action.passwordHash },
        });
        if (claimed.count !== 1) throw new ActivationTokenInvalidException();
        // Every sibling first-password link becomes unusable, including legacy links.
        await tx.activationToken.updateMany({
          where: { userId: token.userId, id: { not: token.id }, usedAt: null },
          data: { revokedAt: new Date() },
        });
      } else if (
        action.userId !== token.userId ||
        !token.user.passwordHash ||
        token.membership.role !== 'ORGANIZATION_ADMIN' ||
        token.membership.status !== 'DISABLED'
      ) {
        throw new ActivationTokenInvalidException();
      }
      await tx.activationToken.update({ where: { id: token.id }, data: { usedAt: new Date() } });
      if (token.membership.role === 'ORGANIZATION_ADMIN')
        await tx.organizationMembership.update({
          where: { id: token.membership.id },
          data: { status: 'ACTIVE' },
        });
      return token;
    });
    await this.audit.record({
      organizationId: result.membership!.organizationId,
      actorType: 'USER',
      actorId: result.userId,
      action: action.passwordHash ? 'USER_ACTIVATED' : 'ADMIN_INVITATION_ACCEPTED',
      targetType: 'OrganizationMembership',
      targetId: result.membershipId,
      ipAddress: context.ipAddress,
      requestId: context.requestId,
      // Proof of which terms were accepted at activation (the request schema requires acceptTerms: true).
      ...(action.passwordHash && { metadata: { termsVersion: TERMS_OF_SERVICE_VERSION } }),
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

  /** Past the limit, an invalid token gets 429 instead of 401. */
  private async countInvalidRefresh(context: RequestContext): Promise<void> {
    const result = await this.limiter.consume(
      `ratelimit:refresh-invalid:${context.ipAddress ?? 'unknown'}`,
      REFRESH_LIMITS.invalidPerIp.limit,
      REFRESH_LIMITS.invalidPerIp.windowSeconds,
    );
    if (!result.allowed) {
      throw new AuthRateLimitedException(result.retryAfterSeconds);
    }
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
