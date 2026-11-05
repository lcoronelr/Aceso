import { isIP } from 'node:net';
import cookieParser from 'cookie-parser';
import type { NextFunction, Request, Response } from 'express';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { parseTrustProxy, type Env } from '@acceso/config';

/**
 * HTTP setup shared by the real bootstrap (main.ts) and the integration
 * test app, so route prefixes, cookie parsing, and client-IP resolution
 * can never drift between what is tested and what runs.
 */
export function configureHttpApp(app: NestExpressApplication, env: Env): void {
  // Without one of these, every request behind a hosting proxy appears to
  // come from the proxy, so all users share every IP-keyed rate limit.
  // See docs/deployment.md "Client IP behind a proxy."
  app.set('trust proxy', parseTrustProxy(env.TRUST_PROXY));
  if (env.CLIENT_IP_HEADER) app.use(clientIpFromHeader(env.CLIENT_IP_HEADER));

  // /health and /health/ready stay unversioned/unprefixed — they're infra
  // liveness/readiness probes, not part of the versioned business API.
  app.setGlobalPrefix('api/v1', { exclude: ['health', 'health/ready'] });

  app.use(cookieParser());
}

/** Overrides request.ip with the edge-set header, ignoring values that are not an IP. */
export function clientIpFromHeader(header: string) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const raw = req.headers[header];
    const value = (Array.isArray(raw) ? raw[0] : raw)?.split(',')[0]?.trim();
    if (value && isIP(value)) {
      Object.defineProperty(req, 'ip', { value, configurable: true });
    }
    next();
  };
}
