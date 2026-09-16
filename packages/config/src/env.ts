import { z } from 'zod';

/**
 * Rejects the class of secret a developer pastes in without thinking —
 * a placeholder word, or a string with so little character variety it
 * couldn't plausibly be `openssl rand -base64 32` output. Not a strength
 * meter: it only exists to catch "SESSION_SECRET=changeme1234567890123456789012"
 * shaped mistakes reaching production, per Phase 7's "reject known
 * development/default secrets in production." See docs/security.md
 * "Environment validation."
 */
const WEAK_SECRET_PATTERN = /^(change.?me|secret|password|test|example|placeholder|x+|0+|1+)/i;

function isWeakSecret(value: string): boolean {
  if (WEAK_SECRET_PATTERN.test(value)) return true;
  const distinctChars = new Set(value.toLowerCase()).size;
  return distinctChars < 8;
}

/**
 * Central environment schema for the whole platform.
 *
 * Only variables actually consumed by shipped code (DB/Redis connectivity,
 * ports, log level, and — as of Phase 2 — the JWT signing secret) are
 * required. Variables that belong to features not built yet (object
 * storage) are declared now so `.env.example` stays authoritative, but
 * stay optional until the phase that consumes them lands and tightens the
 * schema. EMAIL_PROVIDER/EMAIL_FROM became consumed in Phase 7 (see
 * apps/api/src/notifications) and are required in deployed environments. Local development and tests
 * may use the development provider.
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
  // Only consumed when EMAIL_PROVIDER === 'resend' (see
  // apps/api/src/notifications/notifications.module.ts's factory
  // provider) — a real Resend API key, never logged or included in any
  // error thrown by ResendEmailNotificationProvider.
  RESEND_API_KEY: z.string().optional(),

  // Comma-separated list of additional web origins allowed to make
  // credentialed requests, beyond APP_URL itself (e.g. a staging preview
  // domain). Optional: the common single-frontend topology needs nothing
  // here. Never a wildcard — see apps/api/src/main.ts CORS setup.
  ADDITIONAL_CORS_ORIGINS: z.string().optional(),
});

/**
 * Checks that only matter in production/staging — a missing check here
 * would let a genuinely dangerous misconfiguration (an HTTP APP_URL, a
 * copy-pasted placeholder secret) reach a real deployment, whereas the
 * same values are completely normal in local development. Kept as a
 * second pass over the already-shape-validated data (superRefine) rather
 * than folded into individual field schemas, so the "what's wrong" list
 * stays readable per-field first, environment-appropriateness second.
 */
function checkProductionSafety(data: z.infer<typeof envSchema>, ctx: z.RefinementCtx): void {
  const deployed = data.NODE_ENV === 'production' || data.NODE_ENV === 'staging';
  if (deployed && data.EMAIL_PROVIDER !== 'resend')
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['EMAIL_PROVIDER'],
      message:
        'Production and staging require EMAIL_PROVIDER=resend. Development delivery is disabled.',
    });
  if (data.EMAIL_PROVIDER && !['resend', 'dev'].includes(data.EMAIL_PROVIDER))
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['EMAIL_PROVIDER'],
      message: 'Use resend or dev.',
    });
  if (data.EMAIL_PROVIDER === 'resend') {
    if (!data.RESEND_API_KEY?.trim())
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['RESEND_API_KEY'],
        message: 'Set the Resend API key in the hosting secrets.',
      });
    const from = data.EMAIL_FROM?.trim() ?? '';
    const address = from.match(/^[^<>\r\n]+<([^<>]+)>$/)?.[1] ?? from;
    if (!z.string().email().safeParse(address).success || /[\r\n]/.test(from))
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['EMAIL_FROM'],
        message: 'Set an email address on a verified sending domain, optionally Name <email>.',
      });
  }

  if (data.NODE_ENV !== 'production' && data.NODE_ENV !== 'staging') {
    return;
  }

  for (const [key, value] of [
    ['SESSION_SECRET', data.SESSION_SECRET],
    ['IDENTITY_HASH_SECRET', data.IDENTITY_HASH_SECRET],
  ] as const) {
    if (isWeakSecret(value)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [key],
        message: `${key} looks like a placeholder/default value, not a real secret. Generate one with: openssl rand -base64 32`,
      });
    }
  }

  for (const [key, value] of [
    ['APP_URL', data.APP_URL],
    ['API_URL', data.API_URL],
  ] as const) {
    if (!value.startsWith('https://')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [key],
        message: `${key} must use https:// in ${data.NODE_ENV} — camera access, secure cookies, and PWA installability all require it. See docs/deployment.md "HTTPS requirement."`,
      });
    }
  }
}

const validatedEnvSchema = envSchema.superRefine(checkProductionSafety);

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

  const result = validatedEnvSchema.safeParse(source);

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
