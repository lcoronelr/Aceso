import { describe, expect, it } from 'vitest';
import { healthCheckResultSchema, readinessCheckResultSchema } from '../health.js';

describe('healthCheckResultSchema', () => {
  it('accepts a well-formed health result', () => {
    const result = healthCheckResultSchema.safeParse({
      status: 'ok',
      timestamp: new Date().toISOString(),
    });

    expect(result.success).toBe(true);
  });

  it('rejects an invalid status', () => {
    const result = healthCheckResultSchema.safeParse({
      status: 'unknown',
      timestamp: new Date().toISOString(),
    });

    expect(result.success).toBe(false);
  });
});

describe('readinessCheckResultSchema', () => {
  it('accepts a well-formed readiness result', () => {
    const result = readinessCheckResultSchema.safeParse({
      status: 'ok',
      timestamp: new Date().toISOString(),
      dependencies: { database: 'ok', redis: 'ok' },
    });

    expect(result.success).toBe(true);
  });

  it('rejects a missing dependency block', () => {
    const result = readinessCheckResultSchema.safeParse({
      status: 'ok',
      timestamp: new Date().toISOString(),
    });

    expect(result.success).toBe(false);
  });
});
