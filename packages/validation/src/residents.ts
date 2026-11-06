import { z } from 'zod';
import { paginationQuerySchema } from './pagination.js';

export const residentRelationshipTypeSchema = z.enum([
  'OWNER',
  'TENANT',
  'FAMILY_MEMBER',
  'AUTHORIZED_OCCUPANT',
  'OTHER',
]);

export const provisionResidentSchema = z
  .object({
    email: z.string().trim().toLowerCase().email().max(254),
    fullName: z.string().trim().min(1).max(200),
    unitId: z.string().trim().min(1).optional(),
    relationshipType: residentRelationshipTypeSchema.optional(),
    isPrimary: z.boolean().optional(),
  })
  .refine((value) => !value.unitId || value.relationshipType, {
    message: 'relationshipType is required when assigning a unit.',
    path: ['relationshipType'],
  });

export type ProvisionResidentRequest = z.infer<typeof provisionResidentSchema>;

export const updateResidentMembershipSchema = z
  .object({
    status: z.enum(['ACTIVE', 'DISABLED']).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'No fields to update.' });

export type UpdateResidentMembershipRequest = z.infer<typeof updateResidentMembershipSchema>;

export const assignResidentToUnitSchema = z.object({
  membershipId: z.string().trim().min(1),
  relationshipType: residentRelationshipTypeSchema,
  isPrimary: z.boolean().optional(),
});

export type AssignResidentToUnitRequest = z.infer<typeof assignResidentToUnitSchema>;

export const listResidentsQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['ACTIVE', 'DISABLED']).optional(),
});

export type ListResidentsQuery = z.infer<typeof listResidentsQuerySchema>;

/** Bulk CSV import: bounded so one request stays small (JSON body limit is 100 kB). */
export const RESIDENT_IMPORT_MAX_ROWS = 500;

export const residentImportSchema = z.object({
  csv: z.string().min(1).max(90_000),
  dryRun: z.boolean(),
  // Explicit: emails go out only when the admin ticks the box.
  sendActivationEmails: z.boolean().default(false),
});

export type ResidentImportRequest = z.infer<typeof residentImportSchema>;
