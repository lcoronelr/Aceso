import { SetMetadata } from '@nestjs/common';

export const RATE_LIMIT_KEY = 'rateLimit';

export interface RateLimitOptions {
  /** Unique short name for this limit's Redis key namespace. */
  scope: string;
  /** Max requests allowed per window, per (IP + scope) key. */
  limit: number;
  windowSeconds: number;
}

export const RateLimit = (options: RateLimitOptions) => SetMetadata(RATE_LIMIT_KEY, options);
