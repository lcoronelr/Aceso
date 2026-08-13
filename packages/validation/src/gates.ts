import { z } from 'zod';
import { activeStatusFilterSchema, paginationQuerySchema } from './pagination.js';

export const createGateSchema = z.object({
  name: z.string().trim().min(1).max(200),
  code: z.string().trim().min(1).max(64),
  description: z.string().trim().max(500).optional(),
});

export type CreateGateRequest = z.infer<typeof createGateSchema>;

export const updateGateSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    status: activeStatusFilterSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'No fields to update.' });

export type UpdateGateRequest = z.infer<typeof updateGateSchema>;

export const listGatesQuerySchema = paginationQuerySchema.extend({
  status: activeStatusFilterSchema.optional(),
});

export type ListGatesQuery = z.infer<typeof listGatesQuerySchema>;
