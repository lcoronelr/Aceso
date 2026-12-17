import { isAbsolute } from 'node:path';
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
 * apps/api/src/notifications) and are validated for deployed environments. Manual delivery needs only a private
 * outbox path; Resend needs operator-owned credentials. Tests may use the development provider.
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
  EMAIL_OUTBOX_DIR: z.string().optional(),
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

  // Which proxies in front of the API may set X-Forwarded-For, so
  // request.ip (rate limits, audit IPs) is the real client rather than
  // the proxy. Unset = trust none (the socket address is the client). A
  // hop count ("1" for Railway, whose edge proxy sets X-Forwarded-For) or
  // a comma-separated list of proxy addresses/CIDRs/Express presets
  // (loopback, linklocal, uniquelocal). "true" is rejected: it trusts the
  // client-supplied leftmost address. See docs/deployment.md "Client IP
  // behind a proxy."
  TRUST_PROXY: z.string().optional(),

  // Optional WhatsApp arrival notifications through Meta's official
  // WhatsApp Business Platform Cloud API (never unofficial automation).
  // Unset = disabled; residents see "not available yet". See
  // docs/whatsapp-setup.md for the account, template, and consent steps.
  WHATSAPP_PROVIDER: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.enum(['meta']).optional(),
  ),
  WHATSAPP_ACCESS_TOKEN: z.string().optional(),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
  // Graph API version, e.g. v23.0. Required (no default) so it is chosen
  // deliberately against Meta's changelog.
  WHATSAPP_API_VERSION: z.string().optional(),
  // Name of the approved utility template for "visitor arrived", with body
  // parameters {{1}} visitor name, {{2}} gate name, {{3}} time.
  WHATSAPP_TEMPLATE_VISITOR_ENTERED: z.string().optional(),
  WHATSAPP_TEMPLATE_LANGUAGE: z.string().default('es'),

  // Alternative to TRUST_PROXY for platforms that document a single
  // client-IP header their edge sets on every request — Railway documents
  // X-Real-IP (set CLIENT_IP_HEADER=x-real-ip). Only safe when every
  // public route to the API passes through that edge, which overwrites any
  // client-supplied value. Takes precedence over TRUST_PROXY.
  CLIENT_IP_HEADER: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9-]+$/, 'Use a single header name, e.g. x-real-ip.')
      .optional(),
  ),
});

const TRUST_PROXY_PRESETS = new Set(['loopback', 'linklocal', 'uniquelocal']);

/** Converts TRUST_PROXY to Express's `trust proxy` setting, or throws if unsafe. */
export function parseTrustProxy(value: string | undefined): false | number | string[] {
  const trimmed = value?.trim();
  if (!trimmed || trimmed === 'false' || trimmed === '0') return false;
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  if (trimmed === 'true' || trimmed === '*') {
    throw new Error(
      'TRUST_PROXY=true trusts any client-supplied X-Forwarded-For; set a hop count (e.g. 1) or proxy addresses.',
    );
  }
  const entries = trimmed.split(',').map((entry) => entry.trim());
  for (const entry of entries) {
    if (!TRUST_PROXY_PRESETS.has(entry) && !/^[0-9a-fA-F.:]+(\/\d{1,3})?$/.test(entry)) {
      throw new Error(`TRUST_PROXY entry "${entry}" is not an IP address, CIDR, or preset.`);
    }
  }
  return entries;
}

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
  try {
    parseTrustProxy(data.TRUST_PROXY);
  } catch (error) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['TRUST_PROXY'],
      message: (error as Error).message,
    });
  }

  if (data.WHATSAPP_PROVIDER === 'meta') {
    for (const key of [
      'WHATSAPP_ACCESS_TOKEN',
      'WHATSAPP_PHONE_NUMBER_ID',
      'WHATSAPP_TEMPLATE_VISITOR_ENTERED',
    ] as const) {
      if (!data[key]?.trim())
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: `Required when WHATSAPP_PROVIDER=meta. See docs/whatsapp-setup.md.`,
        });
    }
    if (!/^v\d+\.\d+$/.test(data.WHATSAPP_API_VERSION ?? ''))
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['WHATSAPP_API_VERSION'],
        message: 'Set the Graph API version, e.g. v23.0 (check Meta’s WhatsApp changelog).',
      });
    if (data.WHATSAPP_PHONE_NUMBER_ID && !/^\d+$/.test(data.WHATSAPP_PHONE_NUMBER_ID))
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['WHATSAPP_PHONE_NUMBER_ID'],
        message: 'Use the numeric phone number ID from WhatsApp Manager, not the phone number.',
      });
  }

  const deployed = data.NODE_ENV === 'production' || data.NODE_ENV === 'staging';
  if (deployed && !['resend', 'manual'].includes(data.EMAIL_PROVIDER ?? ''))
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['EMAIL_PROVIDER'],
      message: 'Production and staging require EMAIL_PROVIDER=manual or resend.',
    });
  if (data.EMAIL_PROVIDER && !['resend', 'dev', 'manual'].includes(data.EMAIL_PROVIDER))
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['EMAIL_PROVIDER'],
      message: 'Use manual, resend or dev.',
    });
  if (
    data.EMAIL_PROVIDER === 'manual' &&
    (!data.EMAIL_OUTBOX_DIR || !isAbsolute(data.EMAIL_OUTBOX_DIR))
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['EMAIL_OUTBOX_DIR'],
      message: 'Manual delivery requires an absolute private outbox directory.',
    });
  }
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
