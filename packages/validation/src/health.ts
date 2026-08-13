import { z } from 'zod';

export const healthCheckResultSchema = z.object({
  status: z.enum(['ok', 'error']),
  timestamp: z.string().datetime(),
});

export const readinessCheckResultSchema = healthCheckResultSchema.extend({
  dependencies: z.object({
    database: z.enum(['ok', 'error']),
    redis: z.enum(['ok', 'error']),
  }),
});
