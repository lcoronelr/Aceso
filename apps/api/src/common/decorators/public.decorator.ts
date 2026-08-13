import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/**
 * Opts a route out of the global JwtAuthGuard. Authentication is
 * fail-closed by default (every route requires a valid session unless
 * explicitly marked public) so a new controller can't accidentally ship
 * unauthenticated.
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
