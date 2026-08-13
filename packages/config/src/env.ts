import { z } from 'zod';

/**
 * Central environment schema for the whole platform.
 *
 * Only variables actually consumed by shipped code (DB/Redis connectivity,
 * ports, log level, and — as of Phase 2 — the JWT signing secret) are
 * required. Variables that belong to features not built yet (object
 * storage, email) are declared now so `.env.example` stays authoritative,
 * but stay optional until the phase that consumes them lands and tightens
 * the schema.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),

  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),

  API_PORT: z.coerce.number().int().positive().default(4000),
  APP_URL: z.string().url().default('http://localhost:3000'),
  API_URL: z.string().url().default('http://localhost:4000'),

  // Signs access-token JWTs (see @acceso/security). 32+ chars so it carries
  // enough entropy for HS256; generate with `openssl rand -base64 32`.
  SESSION_SECRET: z.string().min(32),

  // Keys the HMAC identity-lookup hash (see @acceso/security
  // hashIdentityLookup) used to safely recognize a repeat visitor's
  // document number within an organization, without storing the
  // document number itself in a form an attacker could brute-force
  // offline. Required as of Phase 5. Generate with `openssl rand -base64 32`.
  IDENTITY_HASH_SECRET: z.string().min(32),

  OBJECT_STORAGE_ENDPOINT: z.string().optional(),
  OBJECT_STORAGE_BUCKET: z.string().optional(),
  OBJECT_STORAGE_ACCESS_KEY: z.string().optional(),
  OBJECT_STORAGE_SECRET_KEY: z.string().optional(),

  EMAIL_PROVIDER: z.string().optional(),
  EMAIL_FROM: z.string().optional(),
});

export type Env = z.infer<typeof envSchema>;

let cachedEnv: Env | undefined;

/**
 * Parses and validates `process.env`, throwing with a readable message that
 * lists every missing/invalid variable so misconfiguration fails at boot,
 * not at first use.
 */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  if (cachedEnv) {
    return cachedEnv;
  }

  const result = envSchema.safeParse(source);

  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }

  cachedEnv = result.data;
  return cachedEnv;
}

/** Test-only helper to bypass the memoized singleton between test cases. */
export function resetEnvCache(): void {
  cachedEnv = undefined;
}
