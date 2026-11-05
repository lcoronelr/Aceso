export type AuthErrorCode =
  | 'AUTH_INVALID_CREDENTIALS'
  | 'AUTH_ACCOUNT_DISABLED'
  | 'AUTH_UNAUTHENTICATED'
  | 'AUTH_SESSION_REVOKED'
  | 'AUTH_REFRESH_TOKEN_INVALID'
  | 'AUTH_REFRESH_TOKEN_REUSE_DETECTED'
  | 'AUTH_RATE_LIMITED'
  | 'AUTH_ORIGIN_MISMATCH'
  | 'AUTH_ACTIVATION_TOKEN_INVALID'
  | 'AUTH_PASSWORD_RESET_TOKEN_INVALID';

export type AuthorizationErrorCode = 'FORBIDDEN_ROLE' | 'FORBIDDEN_TENANT' | 'FORBIDDEN_GATE';

export type ErrorCode =
  | AuthErrorCode
  | AuthorizationErrorCode
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'INVITATION_POLICY_VIOLATION'
  | 'INVITATION_REGISTRATION_INVALID'
  | 'VISITOR_REGISTRATION_POLICY_VIOLATION'
  | 'ORGANIZATION_ADMIN_EMAIL_EXISTS'
  | 'INTERNAL_ERROR';

/**
 * Standard API error envelope. See docs/api.md.
 * Never expose stack traces or raw exception messages through this shape.
 */
export interface ApiErrorResponse {
  error: {
    code: ErrorCode;
    message: string;
    requestId: string;
    /** e.g. field -> issue map for VALIDATION_ERROR */
    metadata?: Record<string, unknown>;
  };
}
