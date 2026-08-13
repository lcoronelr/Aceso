import { describe, expect, it, vi } from 'vitest';
import type { ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import type Redis from 'ioredis';
import { RateLimitGuard } from './rate-limit.guard.js';
import { AuthRateLimitedException } from '../exceptions/app-exception.js';
import type { RateLimitOptions } from '../decorators/rate-limit.decorator.js';

function mockContext(body: unknown = {}, authContext?: { userId: string }): ExecutionContext {
  const request = { ip: '203.0.113.7', body, authContext };
  return {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => undefined,
    getClass: () => undefined,
  } as unknown as ExecutionContext;
}

function guardWith(options: RateLimitOptions | undefined, redisOverrides: Partial<Redis> = {}) {
  const reflector = { getAllAndOverride: () => options } as unknown as Reflector;
  const redis = {
    incr: vi.fn().mockResolvedValue(1),
    expire: vi.fn().mockResolvedValue(1),
    ...redisOverrides,
  } as unknown as Redis;
  return { guard: new RateLimitGuard(reflector, redis), redis };
}

describe('RateLimitGuard', () => {
  it('allows the request through when the route has no @RateLimit', async () => {
    const { guard } = guardWith(undefined);

    await expect(guard.canActivate(mockContext())).resolves.toBe(true);
  });

  it('allows requests under the limit and sets expiry only on the first hit', async () => {
    const { guard, redis } = guardWith({ scope: 'login', limit: 5, windowSeconds: 60 });

    await guard.canActivate(mockContext());

    expect(redis.incr).toHaveBeenCalledWith('ratelimit:login:203.0.113.7:-');
    expect(redis.expire).toHaveBeenCalledWith('ratelimit:login:203.0.113.7:-', 60);
  });

  it('keys separately per email so one account cannot exhaust another IP+email pair', async () => {
    const { guard, redis } = guardWith({ scope: 'login', limit: 5, windowSeconds: 60 });

    await guard.canActivate(mockContext({ email: 'User@Example.com' }));

    expect(redis.incr).toHaveBeenCalledWith('ratelimit:login:203.0.113.7:user@example.com');
  });

  it('keys by authenticated userId when present, ignoring any email in the body', async () => {
    const { guard, redis } = guardWith({ scope: 'invitation-create', limit: 5, windowSeconds: 60 });

    await guard.canActivate(mockContext({}, { userId: 'user-123' }));

    expect(redis.incr).toHaveBeenCalledWith('ratelimit:invitation-create:203.0.113.7:user-123');
  });

  it('rejects once the count exceeds the limit', async () => {
    const { guard } = guardWith(
      { scope: 'login', limit: 3, windowSeconds: 60 },
      { incr: vi.fn().mockResolvedValue(4) },
    );

    await expect(guard.canActivate(mockContext())).rejects.toBeInstanceOf(AuthRateLimitedException);
  });

  it('does not re-set expiry on subsequent hits within the window', async () => {
    const { guard, redis } = guardWith(
      { scope: 'login', limit: 5, windowSeconds: 60 },
      { incr: vi.fn().mockResolvedValue(2) },
    );

    await guard.canActivate(mockContext());

    expect(redis.expire).not.toHaveBeenCalled();
  });
});
