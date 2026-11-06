import { describe, expect, it, vi } from 'vitest';
import type { ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { RateLimitGuard, rateLimitKey } from './rate-limit.guard.js';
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
  options: RateLimitOptions[] | undefined,
  results: RateLimitResult[] = [{ allowed: true, count: 1, retryAfterSeconds: 60 }],
) {
  const reflector = { getAllAndOverride: () => options } as unknown as Reflector;
  const consume = vi.fn();
  for (const result of results) consume.mockResolvedValueOnce(result);
  consume.mockResolvedValue({ allowed: true, count: 1, retryAfterSeconds: 60 });
  return {
    guard: new RateLimitGuard(reflector, { consume } as unknown as RateLimiterService),
    consume,
  };
}

// Window expiry and atomicity are exercised against real Redis in
// test/rate-limits.e2e-spec.ts.
describe('RateLimitGuard', () => {
  it('allows the request through when the route has no @RateLimit', async () => {
    const { guard, consume } = guardWith(undefined);

    await expect(guard.canActivate(mockContext())).resolves.toBe(true);
    expect(consume).not.toHaveBeenCalled();
  });

  it('keys an ip-strategy limit by client IP only, whatever the body contains', async () => {
    const { guard, consume } = guardWith([
      { scope: 'refresh', key: 'ip', limit: 5, windowSeconds: 60 },
    ]);

    await guard.canActivate(mockContext({ email: 'rotate-1@example.com', anything: 'x' }));
    await guard.canActivate(mockContext({ email: 'rotate-2@example.com' }));

    expect(consume.mock.calls.map((call) => call[0])).toEqual([
      'ratelimit:refresh:203.0.113.7:-',
      'ratelimit:refresh:203.0.113.7:-',
    ]);
  });

  it('ignores an authenticated user for an ip-strategy limit', () => {
    expect(
      rateLimitKey('refresh', 'ip', {
        ip: '203.0.113.7',
        body: {},
        authContext: { userId: 'u' } as never,
      }),
    ).toBe('ratelimit:refresh:203.0.113.7:-');
  });

  it('keys an email-strategy limit per normalized email, bounded in length', async () => {
    const { guard, consume } = guardWith([
      { scope: 'login', key: 'email', limit: 5, windowSeconds: 60 },
    ]);

    await guard.canActivate(mockContext({ email: '  User@Example.com ' }));

    expect(consume).toHaveBeenCalledWith('ratelimit:login:203.0.113.7:user@example.com', 5, 60);
    expect(
      rateLimitKey('login', 'email', { ip: '1.1.1.1', body: { email: 'a'.repeat(5000) } } as never)
        .length,
    ).toBeLessThan(300);
  });

  it('keys a user-strategy limit by authenticated userId, ignoring any email in the body', async () => {
    const { guard, consume } = guardWith([
      { scope: 'invitation-create', key: 'user', limit: 5, windowSeconds: 60 },
    ]);

    await guard.canActivate(mockContext({ email: 'other@example.com' }, { userId: 'user-123' }));

    expect(consume).toHaveBeenCalledWith('ratelimit:invitation-create:203.0.113.7:user-123', 5, 60);
  });

  it('enforces every declared limit, so rotating emails still hits the IP ceiling', async () => {
    const { guard } = guardWith(
      [
        { scope: 'login', key: 'email', limit: 10, windowSeconds: 300 },
        { scope: 'login-ip', key: 'ip', limit: 100, windowSeconds: 300 },
      ],
      [
        { allowed: true, count: 1, retryAfterSeconds: 300 },
        { allowed: false, count: 101, retryAfterSeconds: 42 },
      ],
    );

    const error = await guard
      .canActivate(mockContext({ email: 'fresh@example.com' }))
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AuthRateLimitedException);
    expect((error as AuthRateLimitedException).retryAfterSeconds).toBe(42);
  });
});
