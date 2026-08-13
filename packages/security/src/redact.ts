const SENSITIVE_KEY_PATTERN =
  /password|passwordHash|token|tokenHash|refreshToken|accessToken|authorization|secret|cookie/i;

const REDACTED = '[REDACTED]';

/**
 * Recursively strips known-sensitive keys from a plain object before it is
 * logged or persisted (e.g. as AuditEvent.metadata). Applied defensively at
 * the audit/logging boundary so a call site forgetting to omit a sensitive
 * field can't leak it into durable logs.
 */
export function redactSensitiveData(value: unknown, depth = 0): unknown {
  if (depth > 5 || value === null || typeof value !== 'object') {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveData(item, depth + 1));
  }

  const result: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    result[key] = SENSITIVE_KEY_PATTERN.test(key) ? REDACTED : redactSensitiveData(val, depth + 1);
  }
  return result;
}
