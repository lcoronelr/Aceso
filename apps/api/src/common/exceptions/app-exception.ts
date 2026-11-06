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
  /** Sent as the Retry-After header by AllExceptionsFilter when known. */
  constructor(public readonly retryAfterSeconds?: number) {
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

/**
 * A SECURITY_GUARD attempted to scan/confirm at a gate they don't have
 * an active GuardGateAssignment for — including a gate in a different
 * organization entirely. Deliberately one exception covering both "wrong
 * gate, same org" and "wrong org" (same collapsed-denial rationale as
 * RegistrationTokenInvalidException): the guard has no legitimate reason
 * to distinguish the two, and collapsing them avoids leaking which gate
 * ids/organizations exist. See docs/security.md "Guard authorization."
 */
export class ForbiddenGateException extends AppException {
  constructor(message = 'You are not assigned to this gate.') {
    super('FORBIDDEN_GATE', message, HttpStatus.FORBIDDEN);
  }
}

export class InvitationPolicyViolationException extends AppException {
  constructor(message: string) {
    super('INVITATION_POLICY_VIOLATION', message, HttpStatus.BAD_REQUEST);
  }
}

/**
 * Registration-token rejection, for POST /invitations/:token/register.
 * Deliberately one exception covering "not found," "expired," "revoked,"
 * and "not active yet" — POST is a mutation with its own friction (a
 * full registration form, rate limiting) so it doesn't need the same
 * always-200 enumeration defense as GET /invitations/resolve/:token, but
 * there's no reason for it to distinguish MORE than that endpoint
 * already safely reveals. See docs/security.md.
 */
export class RegistrationTokenInvalidException extends AppException {
  constructor(message = 'This registration link is invalid or has expired.') {
    super('INVITATION_REGISTRATION_INVALID', message, HttpStatus.BAD_REQUEST);
  }
}

/**
 * A registration submission doesn't satisfy the organization's
 * OrganizationPolicy visitor-field requirements (e.g. a required
 * document number was omitted). Distinct from
 * InvitationPolicyViolationException, which covers invitation-creation
 * policy — a different step, a different actor (resident vs. visitor),
 * even though both read from the same OrganizationPolicy row.
 */
export class RegistrationPolicyViolationException extends AppException {
  constructor(message: string) {
    super('VISITOR_REGISTRATION_POLICY_VIOLATION', message, HttpStatus.BAD_REQUEST);
  }
}

/**
 * A platform super admin tried to create a new organization with an
 * admin email that already belongs to an existing User. Deliberately a
 * hard stop rather than the resident/guard path's "attach a new
 * membership to the existing identity" behavior: onboarding a brand-new
 * organization is expected to create a dedicated identity for it, not
 * silently graft admin access for an unrelated org onto whichever
 * account happens to already hold that email — see docs/security.md
 * "Admin-controlled provisioning and account activation."
 */
export class OrganizationAdminEmailExistsException extends AppException {
  constructor() {
    super(
      'ORGANIZATION_ADMIN_EMAIL_EXISTS',
      "This email already belongs to an existing account. Use a different email for the new organization's admin.",
      HttpStatus.CONFLICT,
    );
  }
}

export class PasswordResetTokenInvalidException extends AppException {
  constructor() {
    super(
      'AUTH_PASSWORD_RESET_TOKEN_INVALID',
      'This password reset link is invalid, expired, or already used.',
      HttpStatus.BAD_REQUEST,
    );
  }
}
