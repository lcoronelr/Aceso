import { z } from 'zod';
import { paginationQuerySchema } from './pagination.js';

export const listVisitorsQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['ACTIVE', 'BLOCKED', 'ARCHIVED']).optional(),
});

export type ListVisitorsQuery = z.infer<typeof listVisitorsQuerySchema>;

/**
 * Only ACTIVE/BLOCKED are settable through this endpoint — ARCHIVED is a
 * separate lifecycle concern (not exposed via the blocklist UI) and is
 * never reachable through this schema.
 */
export const updateVisitorStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'BLOCKED']),
});

export type UpdateVisitorStatusRequest = z.infer<typeof updateVisitorStatusSchema>;
