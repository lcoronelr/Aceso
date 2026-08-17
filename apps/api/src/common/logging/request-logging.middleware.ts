import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

/**
 * Emits one structured JSON log line per completed request: timestamp,
 * requestId, method, route, status, durationMs, and — when the request
 * was authenticated — userId/organizationId. Reads `req.authContext` /
 * `req.membership` lazily inside the `finish` handler (not at the top of
 * `use()`), so by the time this fires, JwtAuthGuard and
 * OrganizationRolesGuard have already run and populated them, even
 * though this middleware itself executes before any guard. See
 * docs/security.md "Structured logging."
 *
 * Deliberately logs only route shape (`req.route?.path`, e.g.
 * "/organizations/:organizationId/units", not the resolved URL with real
 * ids inline) plus the fields above — never headers, query string, or
 * body, so this can never become a second place a token or document
 * number leaks into logs.
 */
@Injectable()
export class RequestLoggingMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction): void {
    const startedAt = process.hrtime.bigint();

    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
      const line = {
        timestamp: new Date().toISOString(),
        level: res.statusCode >= 500 ? 'error' : 'info',
        requestId: req.id,
        method: req.method,
        route: req.route?.path ? `${req.baseUrl}${req.route.path}` : req.path,
        status: res.statusCode,
        durationMs: Math.round(durationMs * 100) / 100,
        ...(req.authContext ? { userId: req.authContext.userId } : {}),
        ...(req.membership ? { organizationId: req.membership.organizationId } : {}),
      };
      // eslint-disable-next-line no-console -- this IS the log sink.
      console.log(JSON.stringify(line));
    });

    next();
  }
}
