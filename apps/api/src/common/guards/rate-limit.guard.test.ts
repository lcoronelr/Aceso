import { describe, expect, it, vi } from 'vitest';
import type { ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { RateLimitGuard } from './rate-limit.guard.js';
import { AuthRateLimitedException } from '../exceptions/app-exception.js';
import type { RateLimitOptions } from '../decorators/rate-limit.decorator.js';
import type { RateLimitResult, RateLimiterService } from '../../redis/rate-limiter.service.js';

function mockContext(body: unknown = {}, authContext?: { userId: string }): ExecutionContext {
  const request = { ip: '203.0.113.7', body, authContext };
  return {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => undefined,
    getClass: () => undefined,
  } as unknown as ExecutionContext;
}

function guardWith(
  options: RateLimitOptions | undefined,
  result: RateLimitResult = { allowed: true, count: 1, retryAfterSeconds: 60 },
) {
  const reflector = { getAllAndOverride: () => options } as unknown as Reflector;
  const limiter = { consume: vi.fn().mockResolvedValue(result) };
  return {
    guard: new RateLimitGuard(reflector, limiter as unknown as RateLimiterService),
    limiter,
  };
}

// Window expiry and atomicity are exercised against real Redis in
// test/rate-limits.e2e-spec.ts.
describe('RateLimitGuard', () => {
  it('allows the request through when the route has no @RateLimit', async () => {
    const { guard, limiter } = guardWith(undefined);

    await expect(guard.canActivate(mockContext())).resolves.toBe(true);
    expect(limiter.consume).not.toHaveBeenCalled();
  });

  it('allows requests under the limit, passing the route limit and window', async () => {
    const { guard, limiter } = guardWith({ scope: 'login', limit: 5, windowSeconds: 60 });

    await expect(guard.canActivate(mockContext())).resolves.toBe(true);

    expect(limiter.consume).toHaveBeenCalledWith('ratelimit:login:203.0.113.7:-', 5, 60);
  });

  it('keys separately per email so one account cannot exhaust another IP+email pair', async () => {
    const { guard, limiter } = guardWith({ scope: 'login', limit: 5, windowSeconds: 60 });

    await guard.canActivate(mockContext({ email: 'User@Example.com' }));

    expect(limiter.consume).toHaveBeenCalledWith(
      'ratelimit:login:203.0.113.7:user@example.com',
      5,
      60,
    );
  });

  it('keys by authenticated userId when present, ignoring any email in the body', async () => {
    const { guard, limiter } = guardWith({
      scope: 'invitation-create',
      limit: 5,
      windowSeconds: 60,
    });

    await guard.canActivate(mockContext({ email: 'other@example.com' }, { userId: 'user-123' }));

    expect(limiter.consume).toHaveBeenCalledWith(
      'ratelimit:invitation-create:203.0.113.7:user-123',
      5,
      60,
    );
  });

  it('rejects once the count exceeds the limit, carrying the time until the window resets', async () => {
    const { guard } = guardWith(
      { scope: 'login', limit: 3, windowSeconds: 60 },
      { allowed: false, count: 4, retryAfterSeconds: 42 },
    );

    const error = await guard.canActivate(mockContext()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AuthRateLimitedException);
    expect((error as AuthRateLimitedException).retryAfterSeconds).toBe(42);
  });
});
