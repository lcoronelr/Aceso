import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Req,
  Res,
  UseGuards,
  Get,
  Header,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  activateAccountSchema,
  invitationTokenSchema,
  loginRequestSchema,
  passwordResetCompleteSchema,
  passwordResetRequestSchema,
  passwordResetTokenSchema,
  type ActivateAccountRequest,
  type PasswordResetComplete,
  type PasswordResetRequest,
} from '@acceso/validation';
import type {
  LoginResponseDto,
  PasswordResetInspectResponseDto,
  RefreshResponseDto,
} from '@acceso/types';
import type { Env } from '@acceso/config';
import { ENV } from '../config/env.module.js';
import { Public } from '../common/decorators/public.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { RateLimit } from '../common/decorators/rate-limit.decorator.js';
import { RequireTrustedOrigin } from '../common/decorators/require-trusted-origin.decorator.js';
import { RateLimitGuard } from '../common/guards/rate-limit.guard.js';
import { OriginCheckGuard } from '../common/guards/origin-check.guard.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { RefreshTokenInvalidException } from '../common/exceptions/app-exception.js';
import type { AuthContext } from './auth-context.js';
import {
  ACCESS_TOKEN_TTL_SECONDS,
  AuthService,
  REFRESH_LIMITS,
  type IssuedTokens,
} from './auth.service.js';
import { PasswordResetService } from './password-reset.service.js';

const REFRESH_COOKIE_NAME = 'refreshToken';
const REFRESH_COOKIE_PATH = '/api/v1/auth';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly passwordReset: PasswordResetService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Public()
  @UseGuards(RateLimitGuard)
  @RateLimit(
    { scope: 'login', key: 'email', limit: 10, windowSeconds: 300 },
    // Bounds spraying many accounts from one address; generous for shared NAT.
    { scope: 'login-ip', key: 'ip', limit: 100, windowSeconds: 300 },
  )
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body(new ZodValidationPipe(loginRequestSchema)) body: { email: string; password: string },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LoginResponseDto> {
    const { tokens, user } = await this.authService.login(body.email, body.password, {
      ipAddress: req.ip,
      userAgent: req.header('user-agent'),
      requestId: req.id,
    });

    this.setRefreshCookie(res, tokens);

    return {
      accessToken: tokens.accessToken,
      accessTokenExpiresInSeconds: ACCESS_TOKEN_TTL_SECONDS,
      user,
    };
  }

  @Public()
  @UseGuards(RateLimitGuard, OriginCheckGuard)
  @RateLimit({ scope: 'refresh', key: 'ip', ...REFRESH_LIMITS.perIp })
  @RequireTrustedOrigin()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<RefreshResponseDto> {
    const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
    if (!rawRefreshToken) {
      throw new RefreshTokenInvalidException();
    }

    const tokens = await this.authService.refresh(rawRefreshToken, {
      ipAddress: req.ip,
      userAgent: req.header('user-agent'),
      requestId: req.id,
    });

    this.setRefreshCookie(res, tokens);

    return {
      accessToken: tokens.accessToken,
      accessTokenExpiresInSeconds: ACCESS_TOKEN_TTL_SECONDS,
    };
  }

  @Public()
  @UseGuards(RateLimitGuard)
  @RateLimit({ scope: 'activate', key: 'ip', limit: 10, windowSeconds: 300 })
  @Post('activate')
  @HttpCode(HttpStatus.NO_CONTENT)
  async activate(
    @Body(new ZodValidationPipe(activateAccountSchema)) body: ActivateAccountRequest,
    @Req() req: Request,
  ): Promise<void> {
    await this.authService.activate(body.token, body.password, {
      ipAddress: req.ip,
      userAgent: req.header('user-agent'),
      requestId: req.id,
    });
  }

  /**
   * 204 for every well-formed email whether or not an account exists — see
   * PasswordResetService.request. The guard bounds one IP+email pair; the
   * service also bounds one IP across emails and emails per account.
   */
  @Public()
  @UseGuards(RateLimitGuard)
  @RateLimit({ scope: 'password-reset-request', key: 'email', limit: 5, windowSeconds: 900 })
  @Post('password-reset/request')
  @HttpCode(HttpStatus.NO_CONTENT)
  async requestPasswordReset(
    @Body(new ZodValidationPipe(passwordResetRequestSchema)) body: PasswordResetRequest,
    @Req() req: Request,
  ): Promise<void> {
    await this.passwordReset.request(body.email, {
      ipAddress: req.ip,
      userAgent: req.header('user-agent'),
      requestId: req.id,
    });
  }

  @Public()
  @UseGuards(RateLimitGuard)
  @RateLimit({ scope: 'password-reset-inspect', key: 'ip', limit: 30, windowSeconds: 300 })
  @Post('password-reset/inspect')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  inspectPasswordReset(
    @Body(new ZodValidationPipe(passwordResetTokenSchema)) body: { token: string },
  ): Promise<PasswordResetInspectResponseDto> {
    return this.passwordReset.inspect(body.token);
  }

  @Public()
  @UseGuards(RateLimitGuard)
  @RateLimit({ scope: 'password-reset-complete', key: 'ip', limit: 10, windowSeconds: 300 })
  @Post('password-reset/complete')
  @HttpCode(HttpStatus.NO_CONTENT)
  async completePasswordReset(
    @Body(new ZodValidationPipe(passwordResetCompleteSchema)) body: PasswordResetComplete,
    @Req() req: Request,
  ): Promise<void> {
    await this.passwordReset.complete(body.token, body.password, {
      ipAddress: req.ip,
      userAgent: req.header('user-agent'),
      requestId: req.id,
    });
  }

  @Public()
  @UseGuards(RateLimitGuard)
  @RateLimit({ scope: 'invitation-inspect', key: 'ip', limit: 30, windowSeconds: 300 })
  @Post('invitation')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  inspectInvitation(@Body(new ZodValidationPipe(invitationTokenSchema)) body: { token: string }) {
    return this.authService.inspectInvitation(body.token);
  }

  @Post('accept-invitation')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(RateLimitGuard)
  @RateLimit({ scope: 'invitation-accept', key: 'user', limit: 10, windowSeconds: 300 })
  acceptInvitation(
    @Body(new ZodValidationPipe(invitationTokenSchema)) body: { token: string },
    @CurrentUser() user: AuthContext,
    @Req() req: Request,
  ) {
    return this.authService.acceptInvitation(body.token, user.userId, {
      ipAddress: req.ip,
      requestId: req.id,
    });
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @CurrentUser() user: AuthContext,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.authService.logout(user.sessionId, user.userId, {
      ipAddress: req.ip,
      userAgent: req.header('user-agent'),
      requestId: req.id,
    });
    this.clearRefreshCookie(res);
  }

  @Post('logout-all')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logoutAll(
    @CurrentUser() user: AuthContext,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.authService.logoutAllSessions(user.userId, {
      ipAddress: req.ip,
      userAgent: req.header('user-agent'),
      requestId: req.id,
    });
    this.clearRefreshCookie(res);
  }

  @Get('me')
  async me(@CurrentUser() user: AuthContext) {
    return this.authService.getAuthenticatedUser(user.userId);
  }

  private setRefreshCookie(res: Response, tokens: IssuedTokens): void {
    res.cookie(REFRESH_COOKIE_NAME, tokens.refreshToken, {
      httpOnly: true,
      secure: this.env.NODE_ENV === 'production',
      sameSite: this.refreshCookieSameSite(),
      path: REFRESH_COOKIE_PATH,
      expires: tokens.refreshTokenExpiresAt,
    });
  }

  private clearRefreshCookie(res: Response): void {
    res.clearCookie(REFRESH_COOKIE_NAME, {
      httpOnly: true,
      secure: this.env.NODE_ENV === 'production',
      sameSite: this.refreshCookieSameSite(),
      path: REFRESH_COOKIE_PATH,
    });
  }

  /**
   * `strict` locally, where the web app and API are always the same site
   * (same host, different port only - SameSite ignores port). In a real
   * deployment the web app and API commonly live on different
   * subdomains-of-a-shared-suffix that browsers still treat as different
   * *sites* (confirmed against Railway's own `*.up.railway.app` — that
   * suffix is registrable-domain-isolated, exactly to stop one customer's
   * subdomain from reading another's cookies), which `strict` (and even
   * `lax`) silently refuses to send on any cross-site request - the
   * browser never stores the cookie in the first place. `none` requires
   * `Secure`, which is already tied to the same NODE_ENV=production
   * condition, so this never enables `none` without it. OriginCheckGuard
   * (see its own docstring) is the actual CSRF defense either way - this
   * cookie attribute is defense in depth, not the primary control.
   */
  private refreshCookieSameSite(): 'strict' | 'none' {
    return this.env.NODE_ENV === 'production' ? 'none' : 'strict';
  }
}
