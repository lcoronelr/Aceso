import { describe, expect, it, vi } from 'vitest';
import { HealthController } from './health.controller.js';

describe('HealthController', () => {
  it('liveness reports ok without touching any dependency', () => {
    const controller = new HealthController(
      {} as never, // HealthCheckService unused by liveness()
      {} as never,
      {} as never,
    );

    const result = controller.liveness();

    expect(result.status).toBe('ok');
    expect(() => new Date(result.timestamp).toISOString()).not.toThrow();
  });

  it('readiness delegates to Terminus with both indicators', async () => {
    const healthCheck = vi.fn().mockResolvedValue({ status: 'ok', details: {} });
    const controller = new HealthController(
      { check: healthCheck } as never,
      { isHealthy: vi.fn() } as never,
      { isHealthy: vi.fn() } as never,
    );

    await controller.readiness();

    expect(healthCheck).toHaveBeenCalledTimes(1);
    const checks = healthCheck.mock.calls[0]?.[0] as Array<() => unknown>;
    expect(checks).toHaveLength(2);
  });
});
