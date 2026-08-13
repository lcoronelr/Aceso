import type { PlatformRole } from '@acceso/database';

/**
 * What JwtAuthGuard attaches to `request.authContext` after verifying the
 * access token AND confirming the session is still valid in the database.
 * Deliberately does not carry organization roles — those are always
 * resolved fresh per-request by OrganizationRolesGuard.
 */
export interface AuthContext {
  userId: string;
  sessionId: string;
  email: string;
  platformRole: PlatformRole | null;
}

declare module 'express' {
  interface Request {
    authContext?: AuthContext;
  }
}
