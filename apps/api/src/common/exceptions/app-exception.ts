import { HttpException, HttpStatus } from '@nestjs/common';
import type { ErrorCode } from '@acceso/types';

/**
 * Exception carrying a stable, machine-readable error code alongside the
 * HTTP status, so the response envelope (see AllExceptionsFilter) always
 * exposes `error.code` for client branching without ever exposing an
 * internal exception message.
 */
export class AppException extends HttpException {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    status: HttpStatus = HttpStatus.BAD_REQUEST,
  ) {
    super(message, status);
  }
}

export class InvalidCredentialsException extends AppException {
  constructor() {
    super('AUTH_INVALID_CREDENTIALS', 'Invalid email or password.', HttpStatus.UNAUTHORIZED);
  }
}

export class AccountDisabledException extends AppException {
  constructor() {
    super('AUTH_ACCOUNT_DISABLED', 'This account has been disabled.', HttpStatus.UNAUTHORIZED);
  }
}

export class UnauthenticatedException extends AppException {
  constructor(message = 'Authentication required.') {
    super('AUTH_UNAUTHENTICATED', message, HttpStatus.UNAUTHORIZED);
  }
}

export class SessionRevokedException extends AppException {
  constructor() {
    super(
      'AUTH_SESSION_REVOKED',
      'This session is no longer valid. Please log in again.',
      HttpStatus.UNAUTHORIZED,
    );
  }
}

export class RefreshTokenInvalidException extends AppException {
  constructor() {
    super(
      'AUTH_REFRESH_TOKEN_INVALID',
      'Invalid or expired refresh token.',
      HttpStatus.UNAUTHORIZED,
    );
  }
}

export class RefreshTokenReuseException extends AppException {
  constructor() {
    super(
      'AUTH_REFRESH_TOKEN_REUSE_DETECTED',
      'This session was terminated for security reasons. Please log in again.',
      HttpStatus.UNAUTHORIZED,
    );
  }
}

export class AuthRateLimitedException extends AppException {
  constructor() {
    super(
      'AUTH_RATE_LIMITED',
      'Too many attempts. Please try again later.',
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}

export class ActivationTokenInvalidException extends AppException {
  constructor() {
    super(
      'AUTH_ACTIVATION_TOKEN_INVALID',
      'This activation link is invalid or has expired.',
      HttpStatus.UNAUTHORIZED,
    );
  }
}

export class OriginMismatchException extends AppException {
  constructor() {
    super('AUTH_ORIGIN_MISMATCH', 'Request origin could not be verified.', HttpStatus.FORBIDDEN);
  }
}

export class ForbiddenRoleException extends AppException {
  constructor(message = 'You do not have permission to perform this action.') {
    super('FORBIDDEN_ROLE', message, HttpStatus.FORBIDDEN);
  }
}

export class ForbiddenTenantException extends AppException {
  constructor(message = 'You do not have access to this organization.') {
    super('FORBIDDEN_TENANT', message, HttpStatus.FORBIDDEN);
  }
}

export class InvitationPolicyViolationException extends AppException {
  constructor(message: string) {
    super('INVITATION_POLICY_VIOLATION', message, HttpStatus.BAD_REQUEST);
  }
}
