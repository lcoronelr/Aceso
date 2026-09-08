import { z } from 'zod';
import { paginationQuerySchema } from './pagination.js';

/**
 * V1 accepted only SINGLE_USE/DAY_PASS; RECURRING joined post-Phase-7
 * (see RecurrenceRule). The DB enum (InvitationType) has further values
 * reserved for later phases — creating an EVENT/etc. invitation is
 * still rejected here, not by the schema.
 */
export const invitationTypeSchema = z.enum(['SINGLE_USE', 'DAY_PASS', 'RECURRING']);

/**
 * "HH:mm" only, organization-local wall-clock — see RecurrenceRule's
 * schema doc comment for why this is never converted to a UTC instant
 * client-side the way validFrom/validUntil are.
 */
const hhMmSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Must be in HH:mm format.');

export const recurrenceScheduleSchema = z
  .object({
    /** 0=Sunday..6=Saturday. */
    daysOfWeek: z.array(z.number().int().min(0).max(6)).min(1).max(7),
    startTime: hhMmSchema,
    endTime: hhMmSchema,
    maxVisits: z.number().int().min(1).max(100_000).optional(),
  })
  .refine((value) => value.endTime > value.startTime, {
    // Lexicographic comparison is correct here: both are fixed-width
    // zero-padded "HH:mm" strings, so string order matches time order.
    message: 'endTime must be after startTime.',
    path: ['endTime'],
  });

export type RecurrenceScheduleRequest = z.infer<typeof recurrenceScheduleSchema>;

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
    // handling." For RECURRING these are still required — they carry
    // the OUTER date range (e.g. "Sep 1 to Dec 31"), not a fixed visit
    // window.
    validFrom: z.string().datetime(),
    validUntil: z.string().datetime(),
    /** Required if and only if type === 'RECURRING'. */
    recurrence: recurrenceScheduleSchema.optional(),
  })
  .refine((value) => new Date(value.validUntil) > new Date(value.validFrom), {
    message: 'validUntil must be after validFrom.',
    path: ['validUntil'],
  })
  .superRefine((value, ctx) => {
    if (value.type === 'RECURRING' && !value.recurrence) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'recurrence is required for a RECURRING invitation.',
        path: ['recurrence'],
      });
    }
    if (value.type !== 'RECURRING' && value.recurrence) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'recurrence is only accepted for a RECURRING invitation.',
        path: ['recurrence'],
      });
    }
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
