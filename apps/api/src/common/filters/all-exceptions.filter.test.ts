import { describe, expect, it, vi } from 'vitest';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { ArgumentsHost } from '@nestjs/common';
import { AllExceptionsFilter } from './all-exceptions.filter.js';
import {
  ForbiddenTenantException,
  InvalidCredentialsException,
} from '../exceptions/app-exception.js';

function mockHost(requestId = 'req-1') {
  const json = vi.fn();
  const status = vi.fn().mockReturnValue({ json });
  const response = { status };
  const request = { id: requestId, method: 'GET', url: '/test' };

  const host = {
    switchToHttp: () => ({
      getResponse: () => response,
      getRequest: () => request,
    }),
  } as unknown as ArgumentsHost;

  return { host, status, json };
}

describe('AllExceptionsFilter', () => {
  it('maps an AppException to its declared code, status, and message', () => {
    const filter = new AllExceptionsFilter();
    const { host, status, json } = mockHost('req-42');

    filter.catch(new InvalidCredentialsException(), host);

    expect(status).toHaveBeenCalledWith(401);
    expect(json).toHaveBeenCalledWith({
      error: {
        code: 'AUTH_INVALID_CREDENTIALS',
        message: 'Invalid email or password.',
        requestId: 'req-42',
        metadata: undefined,
      },
    });
  });

  it('maps a ForbiddenTenantException to 403 / FORBIDDEN_TENANT', () => {
    const filter = new AllExceptionsFilter();
    const { host, status, json } = mockHost();

    filter.catch(new ForbiddenTenantException(), host);

    expect(status).toHaveBeenCalledWith(403);
    expect(json.mock.calls[0]?.[0].error.code).toBe('FORBIDDEN_TENANT');
  });

  it('maps a generic NotFoundException to NOT_FOUND', () => {
    const filter = new AllExceptionsFilter();
    const { host, status, json } = mockHost();

    filter.catch(new NotFoundException('nope'), host);

    expect(status).toHaveBeenCalledWith(404);
    expect(json.mock.calls[0]?.[0].error.code).toBe('NOT_FOUND');
  });

  it('maps a generic ConflictException to CONFLICT', () => {
    const filter = new AllExceptionsFilter();
    const { host, status, json } = mockHost();

    filter.catch(new ConflictException('already exists'), host);

    expect(status).toHaveBeenCalledWith(409);
    expect(json.mock.calls[0]?.[0].error.code).toBe('CONFLICT');
  });

  it('maps a generic ForbiddenException to FORBIDDEN_ROLE', () => {
    const filter = new AllExceptionsFilter();
    const { host, json } = mockHost();

    filter.catch(new ForbiddenException(), host);

    expect(json.mock.calls[0]?.[0].error.code).toBe('FORBIDDEN_ROLE');
  });

  it('surfaces validation field errors as metadata', () => {
    const filter = new AllExceptionsFilter();
    const { host, json } = mockHost();

    filter.catch(
      new BadRequestException({ message: 'Validation failed.', fields: { email: 'Required' } }),
      host,
    );

    expect(json.mock.calls[0]?.[0].error.metadata).toEqual({ fields: { email: 'Required' } });
  });

  it('never leaks a raw Error message or stack for unknown exceptions', () => {
    const filter = new AllExceptionsFilter();
    const { host, status, json } = mockHost();

    filter.catch(new Error('super secret internal detail: db password is hunter2'), host);

    expect(status).toHaveBeenCalledWith(500);
    const body = json.mock.calls[0]?.[0];
    expect(body.error.code).toBe('INTERNAL_ERROR');
    expect(body.error.message).toBe('An unexpected error occurred.');
    expect(JSON.stringify(body)).not.toContain('hunter2');
  });
});
