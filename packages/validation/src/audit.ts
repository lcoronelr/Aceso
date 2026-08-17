import { z } from 'zod';
import { paginationQuerySchema } from './pagination.js';

export const listAuditEventsQuerySchema = paginationQuerySchema.extend({
  action: z.string().trim().min(1).max(100).optional(),
});

export type ListAuditEventsQuery = z.infer<typeof listAuditEventsQuerySchema>;
