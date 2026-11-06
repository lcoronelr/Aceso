import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import type { ApiErrorResponse, ErrorCode } from '@acceso/types';
import { redactSensitiveData } from '@acceso/security';
import { AppException, AuthRateLimitedException } from '../exceptions/app-exception.js';

function codeForStatus(status: number): ErrorCode {
  switch (status) {
    case HttpStatus.UNAUTHORIZED:
      return 'AUTH_UNAUTHENTICATED';
    case HttpStatus.FORBIDDEN:
      return 'FORBIDDEN_ROLE';
    case HttpStatus.NOT_FOUND:
      return 'NOT_FOUND';
    case HttpStatus.CONFLICT:
      return 'CONFLICT';
    case HttpStatus.TOO_MANY_REQUESTS:
      return 'AUTH_RATE_LIMITED';
    case HttpStatus.INTERNAL_SERVER_ERROR:
      return 'INTERNAL_ERROR';
    default:
      return 'VALIDATION_ERROR';
  }
}

/**
 * Converts every thrown error into the standardized { error: { code,
 * message, requestId } } envelope (docs/api.md), and guarantees no stack
 * trace or raw exception message ever reaches a client for anything that
 * isn't an explicitly-thrown AppException.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('ExceptionFilter');

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();
    const requestId = request.id ?? 'unknown';

    const { status, code, message, metadata } = this.resolve(exception);

    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(
        `[${requestId}] Unhandled exception on ${request.method} ${request.url}: ${
          exception instanceof Error
            ? exception.stack
            : JSON.stringify(redactSensitiveData(exception))
        }`,
      );
    }

    if (exception instanceof AuthRateLimitedException && exception.retryAfterSeconds) {
      response.setHeader('Retry-After', String(exception.retryAfterSeconds));
    }

    const body: ApiErrorResponse = { error: { code, message, requestId, metadata } };
    response.status(status).json(body);
  }

  private resolve(exception: unknown): {
    status: number;
    code: ErrorCode;
    message: string;
    metadata?: Record<string, unknown>;
  } {
    if (exception instanceof AppException) {
      return { status: exception.getStatus(), code: exception.code, message: exception.message };
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const response = exception.getResponse();
      const isObject = typeof response === 'object' && response !== null;
      const message =
        typeof response === 'string'
          ? response
          : ((response as { message?: string | string[] }).message ?? exception.message);
      const fields = isObject
        ? (response as { fields?: Record<string, unknown> }).fields
        : undefined;
      return {
        status,
        code: codeForStatus(status),
        message: Array.isArray(message) ? message.join(', ') : message,
        metadata: fields ? { fields } : undefined,
      };
    }

    return {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred.',
    };
  }
}
