import { randomUUID } from 'node:crypto';
import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

declare module 'express' {
  interface Request {
    id: string;
  }
}

const HEADER = 'x-request-id';

/**
 * Assigns a request id (reusing an inbound one if a trusted upstream proxy
 * already set it) so every log line and error response for a request can
 * be correlated, per docs/security.md's observability requirements.
 */
@Injectable()
export class RequestIdMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction): void {
    const inbound = req.header(HEADER);
    req.id = inbound && inbound.length <= 200 ? inbound : randomUUID();
    res.setHeader(HEADER, req.id);
    next();
  }
}
