import jwt from 'jsonwebtoken';

/**
 * Access-token claims are deliberately minimal: which user, which session.
 * Role/organization membership is never embedded here — it must always be
 * re-resolved from the database on each request, since a JWT claim can't
 * be revoked before its natural expiry and would otherwise go stale the
 * moment a membership or role changes.
 */
export interface AccessTokenPayload {
  sub: string;
  sid: string;
}

const ISSUER = 'acceso-api';
const ALGORITHM = 'HS256';

export function signAccessToken(
  payload: AccessTokenPayload,
  secret: string,
  expiresInSeconds: number,
): string {
  return jwt.sign(payload, secret, {
    algorithm: ALGORITHM,
    expiresIn: expiresInSeconds,
    issuer: ISSUER,
  });
}

export class AccessTokenError extends Error {}

export function verifyAccessToken(token: string, secret: string): AccessTokenPayload {
  try {
    const decoded = jwt.verify(token, secret, {
      algorithms: [ALGORITHM],
      issuer: ISSUER,
    });

    if (
      typeof decoded === 'string' ||
      typeof decoded.sub !== 'string' ||
      typeof decoded.sid !== 'string'
    ) {
      throw new AccessTokenError('Malformed access token payload');
    }

    return { sub: decoded.sub, sid: decoded.sid };
  } catch (error) {
    if (error instanceof AccessTokenError) {
      throw error;
    }
    throw new AccessTokenError((error as Error).message);
  }
}
