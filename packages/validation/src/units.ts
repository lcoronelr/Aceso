import { z } from 'zod';
import { activeStatusFilterSchema, paginationQuerySchema } from './pagination.js';

export const createUnitSchema = z.object({
  code: z.string().trim().min(1).max(64),
  displayName: z.string().trim().min(1).max(200),
  building: z.string().trim().max(200).optional(),
  floor: z.string().trim().max(50).optional(),
  unitNumber: z.string().trim().max(50).optional(),
  lotNumber: z.string().trim().max(50).optional(),
});

export type CreateUnitRequest = z.infer<typeof createUnitSchema>;

export const updateUnitSchema = z
  .object({
    displayName: z.string().trim().min(1).max(200).optional(),
    building: z.string().trim().max(200).nullable().optional(),
    floor: z.string().trim().max(50).nullable().optional(),
    unitNumber: z.string().trim().max(50).nullable().optional(),
    lotNumber: z.string().trim().max(50).nullable().optional(),
    status: activeStatusFilterSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'No fields to update.' });

export type UpdateUnitRequest = z.infer<typeof updateUnitSchema>;

export const listUnitsQuerySchema = paginationQuerySchema.extend({
  status: activeStatusFilterSchema.optional(),
});

export type ListUnitsQuery = z.infer<typeof listUnitsQuerySchema>;
