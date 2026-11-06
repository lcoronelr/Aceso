import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { loadEnv, type Env } from '@acceso/config';
import { AppModule } from '../../src/app.module.js';
import { ENV } from '../../src/config/env.module.js';
import { configureHttpApp } from '../../src/http-setup.js';

/**
 * Builds a fully-wired Nest application for integration/E2E tests,
 * sharing the production HTTP setup (global prefix, cookie parsing,
 * trust proxy) so route paths, cookies, and client IPs match reality.
 */
export async function createTestApp(
  envOverrides: Partial<Env> = {},
  providerOverrides: { provide: symbol | string; useValue: unknown }[] = [],
): Promise<INestApplication> {
  let builder = Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(ENV)
    .useValue({ ...loadEnv(), ...envOverrides });
  for (const override of providerOverrides) {
    builder = builder.overrideProvider(override.provide).useValue(override.useValue);
  }
  const moduleRef = await builder.compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>();
  configureHttpApp(app, app.get<Env>(ENV));
  await app.init();

  return app;
}
