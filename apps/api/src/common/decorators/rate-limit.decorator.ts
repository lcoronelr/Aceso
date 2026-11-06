import { SetMetadata } from '@nestjs/common';

export const RATE_LIMIT_KEY = 'rateLimit';

/**
 * What a bucket is keyed by, besides the scope and trusted client IP:
 * - `ip`: the client IP alone. Required for anything a caller could vary
 *   to mint fresh buckets (public routes read the raw body before
 *   validation, so any body field is caller-chosen).
 * - `user`: the authenticated user id (server-derived), so users sharing
 *   a NAT never share a bucket. Falls back to IP-only if unauthenticated.
 * - `email`: IP plus the normalized body `email`, bounding one account's
 *   attempts. Only paired with an `ip` limit on the same route, because a
 *   caller can rotate the email freely.
 */
export type RateLimitKeyStrategy = 'ip' | 'user' | 'email';

export interface RateLimitOptions {
  /** Unique short name for this limit's Redis key namespace. */
  scope: string;
  key: RateLimitKeyStrategy;
  /** Max requests allowed per window, per key. */
  limit: number;
  windowSeconds: number;
}

/** One or more limits; every one must allow the request. */
export const RateLimit = (...options: RateLimitOptions[]) => SetMetadata(RATE_LIMIT_KEY, options);
