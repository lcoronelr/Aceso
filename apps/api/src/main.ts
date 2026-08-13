import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { loadEnv } from '@acceso/config';
import { AppModule } from './app.module.js';

async function bootstrap(): Promise<void> {
  // Validated first, outside Nest's DI, so a misconfigured environment
  // fails immediately with a readable message instead of a deep stack
  // trace from whichever provider first touched process.env.
  const env = loadEnv();

  const app = await NestFactory.create(AppModule, {
    logger: ['error', 'warn', 'log'],
  });

  app.enableCors({ origin: env.APP_URL, credentials: true });

  await app.listen(env.API_PORT);
}

bootstrap().catch((error: unknown) => {
  console.error('Fatal error during API bootstrap:', error);
  process.exit(1);
});
