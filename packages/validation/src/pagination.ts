import { z } from 'zod';

/**
 * Shared list-query shape for every tenant-scoped list endpoint. Page-based
 * (not cursor-based) per Phase 3's admin-UI requirements — admins need
 * "page 3 of 9," which cursor pagination doesn't give for free.
 */
export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().positive().max(100_000).default(1),
  limit: z.coerce.number().int().positive().max(100).default(25),
  search: z.string().trim().max(200).optional(),
});

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

export const activeStatusFilterSchema = z.enum(['ACTIVE', 'INACTIVE']);
