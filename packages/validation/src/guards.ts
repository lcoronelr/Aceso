import { z } from 'zod';
import { paginationQuerySchema } from './pagination.js';

export const provisionGuardSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  fullName: z.string().trim().min(1).max(200),
  gateId: z.string().trim().min(1).optional(),
});

export type ProvisionGuardRequest = z.infer<typeof provisionGuardSchema>;

export const updateGuardMembershipSchema = z
  .object({
    status: z.enum(['ACTIVE', 'DISABLED']).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'No fields to update.' });

export type UpdateGuardMembershipRequest = z.infer<typeof updateGuardMembershipSchema>;

export const assignGuardToGateSchema = z.object({
  membershipId: z.string().trim().min(1),
});

export type AssignGuardToGateRequest = z.infer<typeof assignGuardToGateSchema>;

export const listGuardsQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['ACTIVE', 'DISABLED']).optional(),
});

export type ListGuardsQuery = z.infer<typeof listGuardsQuerySchema>;
