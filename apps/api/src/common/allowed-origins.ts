import type { Env } from '@acceso/config';

/**
 * The single source of truth for "which frontend origins are ours" -
 * shared by main.ts's CORS config and OriginCheckGuard's stricter
 * same-origin CSRF check, so the two never drift (e.g. a dev/staging
 * origin added to ADDITIONAL_CORS_ORIGINS for cross-origin reads must
 * also be trusted for cookie-mutating requests, or refresh/login would
 * CORS-succeed but CSRF-reject).
 */
export function getAllowedOrigins(env: Pick<Env, 'APP_URL' | 'ADDITIONAL_CORS_ORIGINS'>): string[] {
  const additionalOrigins = (env.ADDITIONAL_CORS_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
  return [env.APP_URL, ...additionalOrigins];
}
