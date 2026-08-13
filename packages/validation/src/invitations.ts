import { z } from 'zod';
import { paginationQuerySchema } from './pagination.js';

/**
 * V1 only accepts these two through the API, even though the DB enum
 * (InvitationType) has more values reserved for later phases — creating
 * a RECURRING/EVENT/etc. invitation is rejected here, not by the schema.
 */
export const invitationTypeSchema = z.enum(['SINGLE_USE', 'DAY_PASS']);

/**
 * The effective status a resident actually sees — richer than the three
 * values InvitationStatus stores, since EXPIRED and "not active yet" are
 * derived from validFrom/validUntil rather than persisted. See
 * InvitationsService.computeEffectiveStatus.
 */
export const invitationEffectiveStatusSchema = z.enum([
  'PENDING_REGISTRATION',
  'NOT_ACTIVE_YET',
  'REGISTERED',
  'EXPIRED',
  'REVOKED',
]);

export const createInvitationSchema = z
  .object({
    unitId: z.string().trim().min(1),
    visitorName: z.string().trim().min(1).max(200),
    visitorPhone: z.string().trim().min(1).max(30).optional(),
    vehiclePlate: z
      .string()
      .trim()
      .min(1)
      .max(20)
      .transform((value) => value.toUpperCase())
      .optional(),
    type: invitationTypeSchema,
    // Full ISO 8601 UTC instants only ("Z"-suffixed) — the client is
    // responsible for converting organization-local wall-clock input to
    // UTC before this ever reaches the API. See docs/security.md "Time
    // handling."
    validFrom: z.string().datetime(),
    validUntil: z.string().datetime(),
  })
  .refine((value) => new Date(value.validUntil) > new Date(value.validFrom), {
    message: 'validUntil must be after validFrom.',
    path: ['validUntil'],
  });

export type CreateInvitationRequest = z.infer<typeof createInvitationSchema>;

export const listInvitationsQuerySchema = paginationQuerySchema.extend({
  status: invitationEffectiveStatusSchema.optional(),
});

export type ListInvitationsQuery = z.infer<typeof listInvitationsQuerySchema>;

export const revokeInvitationSchema = z.object({
  reason: z.string().trim().min(1).max(500).optional(),
});

export type RevokeInvitationRequest = z.infer<typeof revokeInvitationSchema>;
