import { Inject, Injectable } from '@nestjs/common';
import type Redis from 'ioredis';
import { REDIS_CLIENT } from './redis.constants.js';

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  /** Seconds until the current window resets — sent as Retry-After on a 429. */
  retryAfterSeconds: number;
}

/**
 * INCR and EXPIRE in one script, so a crash or dropped connection between
 * the two can never leave a counter without an expiry (a permanent
 * lockout). The TTL check also repairs any such key left behind by the
 * earlier two-command implementation.
 */
const CONSUME_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
if redis.call('TTL', KEYS[1]) < 0 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
end
return { count, redis.call('TTL', KEYS[1]) }
`;

/** Fixed-window counters in Redis, shared by RateLimitGuard and the refresh endpoint. */
@Injectable()
export class RateLimiterService {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  async consume(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult> {
    const [count, ttl] = (await this.redis.eval(CONSUME_SCRIPT, 1, key, windowSeconds)) as [
      number,
      number,
    ];
    return {
      allowed: count <= limit,
      count,
      retryAfterSeconds: Math.max(1, ttl),
    };
  }
}
