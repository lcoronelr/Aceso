import { describe, expect, it } from 'vitest';
import type { ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { OriginCheckGuard } from './origin-check.guard.js';
import { OriginMismatchException } from '../exceptions/app-exception.js';

function mockContext(headers: Record<string, string | undefined>): ExecutionContext {
  const request = { header: (name: string) => headers[name.toLowerCase()] };
  return {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => undefined,
    getClass: () => undefined,
  } as unknown as ExecutionContext;
}

function guardWith(required: boolean, additionalCorsOrigins?: string) {
  const reflector = { getAllAndOverride: () => required } as unknown as Reflector;
  const env = {
    APP_URL: 'https://app.acceso.example',
    ADDITIONAL_CORS_ORIGINS: additionalCorsOrigins,
  } as never;
  return new OriginCheckGuard(reflector, env);
}

describe('OriginCheckGuard', () => {
  it('allows the request through when the route does not require a trusted origin', () => {
    const guard = guardWith(false);

    expect(guard.canActivate(mockContext({}))).toBe(true);
  });

  it('allows a matching Origin header', () => {
    const guard = guardWith(true);

    expect(guard.canActivate(mockContext({ origin: 'https://app.acceso.example' }))).toBe(true);
  });

  it('allows a matching Referer when Origin is absent', () => {
    const guard = guardWith(true);

    expect(
      guard.canActivate(mockContext({ referer: 'https://app.acceso.example/some/page' })),
    ).toBe(true);
  });

  it('allows an Origin listed in ADDITIONAL_CORS_ORIGINS (e.g. a second dev/LAN origin)', () => {
    const guard = guardWith(true, 'https://second.acceso.example, https://third.acceso.example');

    expect(guard.canActivate(mockContext({ origin: 'https://third.acceso.example' }))).toBe(true);
  });

  it('rejects a mismatched Origin', () => {
    const guard = guardWith(true);

    expect(() => guard.canActivate(mockContext({ origin: 'https://evil.example' }))).toThrow(
      OriginMismatchException,
    );
  });

  it('rejects a request with neither Origin nor Referer', () => {
    const guard = guardWith(true);

    expect(() => guard.canActivate(mockContext({}))).toThrow(OriginMismatchException);
  });

  it('rejects a malformed Referer', () => {
    const guard = guardWith(true);

    expect(() => guard.canActivate(mockContext({ referer: 'not-a-url' }))).toThrow(
      OriginMismatchException,
    );
  });
});
