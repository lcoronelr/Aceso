import 'reflect-metadata';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { NestFactory } from '@nestjs/core';
import { loadEnv } from '@acceso/config';
import { AppModule } from './app.module.js';
import { JsonLogger } from './common/logging/json-logger.js';

async function bootstrap(): Promise<void> {
  // Validated first, outside Nest's DI, so a misconfigured environment
  // fails immediately with a readable message instead of a deep stack
  // trace from whichever provider first touched process.env.
  const env = loadEnv();

  const app = await NestFactory.create(AppModule, {
    logger: new JsonLogger(env.LOG_LEVEL),
  });

  // /health and /health/ready stay unversioned/unprefixed — they're infra
  // liveness/readiness probes, not part of the versioned business API.
  app.setGlobalPrefix('api/v1', { exclude: ['health', 'health/ready'] });

  app.use(cookieParser());

  // This API only ever returns JSON (no Swagger UI or other HTML is
  // served — see docs/api.md), so helmet's default CSP ('default-src
  // self') is safe as-is; it has no bearing on the *web app's* camera
  // access, which is governed entirely by apps/web's own headers (see
  // next.config.ts). crossOriginResourcePolicy is relaxed to
  // 'cross-origin': the web app (a different origin/port) fetches this
  // API directly, which the default 'same-origin' CORP would otherwise
  // block independently of the CORS headers below.
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));

  // credentialed cross-origin requests never accept a wildcard origin.
  // APP_URL is always allowed; ADDITIONAL_CORS_ORIGINS covers extra
  // deployments (e.g. a staging preview domain) sharing one API. See
  // docs/security.md "CORS."
  const additionalOrigins = (env.ADDITIONAL_CORS_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
  const allowedOrigins = [env.APP_URL, ...additionalOrigins];
  app.enableCors({ origin: allowedOrigins, credentials: true });

  await app.listen(env.API_PORT);
}

bootstrap().catch((error: unknown) => {
  console.error('Fatal error during API bootstrap:', error);
  process.exit(1);
});
