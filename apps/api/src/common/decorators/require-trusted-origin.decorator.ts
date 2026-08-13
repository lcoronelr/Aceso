import { SetMetadata } from '@nestjs/common';

export const REQUIRE_TRUSTED_ORIGIN_KEY = 'requireTrustedOrigin';

/**
 * Marks a route that relies on an ambient HttpOnly cookie for
 * authentication (refresh, logout) as needing an Origin/Referer check.
 * Routes authenticated purely by a request body (login) don't need this —
 * a cross-site form can't forge a body a legitimate client wouldn't also
 * send, and there's no ambient credential for it to ride along on.
 */
export const RequireTrustedOrigin = () => SetMetadata(REQUIRE_TRUSTED_ORIGIN_KEY, true);
