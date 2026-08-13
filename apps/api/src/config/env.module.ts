import { Global, Module } from '@nestjs/common';
import { loadEnv } from '@acceso/config';

export const ENV = Symbol('ENV');

/**
 * Wraps @acceso/config's zod-validated environment loader as a Nest
 * provider. loadEnv() throws (and therefore fails Nest's bootstrap) if a
 * required variable is missing or malformed, so misconfiguration is caught
 * at process start rather than at first use.
 */
@Global()
@Module({
  providers: [{ provide: ENV, useFactory: () => loadEnv() }],
  exports: [ENV],
})
export class EnvModule {}
