import { z } from 'zod';
import { paginationQuerySchema } from './pagination.js';

/** Shared by scan and entries — both need only the raw pass token. */
export const scanGateSchema = z.object({
  token: z.string().trim().min(1).max(500),
});

export type ScanGateRequest = z.infer<typeof scanGateSchema>;

export const identityCheckResultSchema = z.enum(['MATCHED', 'MISMATCH', 'NOT_PRESENTED']);

/**
 * The client always supplies a fresh UUID per confirm-entry/confirm-exit
 * tap — a retried request (same tap, network hiccup) reuses the same
 * key; a genuinely new action always generates a new one. See
 * docs/security.md "Idempotency."
 */
export const idempotencyKeySchema = z.string().uuid();

export const confirmEntrySchema = z.object({
  token: z.string().trim().min(1).max(500),
  /**
   * Omitted only when the organization's policy doesn't require an
   * identity check at all — the server independently re-verifies the
   * policy requirement rather than trusting this field's absence to mean
   * NOT_REQUIRED. See VisitorRegistrationService-style re-validation
   * precedent in docs/security.md.
   */
  identityCheck: identityCheckResultSchema.optional(),
  /**
   * The guard's own explicit "no" — independent of identity check
   * (e.g. the visitor themself declined to enter, or the guard has an
   * unrelated reason), recorded as GUARD_DENIED. Must be exactly `true`;
   * omit the field entirely for an ordinary confirmation attempt.
   */
  reject: z.literal(true).optional(),
  idempotencyKey: idempotencyKeySchema,
});

export type ConfirmEntryRequest = z.infer<typeof confirmEntrySchema>;

export const confirmExitSchema = z.object({
  token: z.string().trim().min(1).max(500),
  idempotencyKey: idempotencyKeySchema,
});

export type ConfirmExitRequest = z.infer<typeof confirmExitSchema>;

export const listAccessEventsQuerySchema = paginationQuerySchema.extend({
  gateId: z.string().trim().min(1).optional(),
  eventType: z.enum(['ENTRY', 'EXIT', 'DENIED', 'MANUAL_ENTRY', 'MANUAL_EXIT']).optional(),
  unitId: z.string().trim().min(1).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
});

export type ListAccessEventsQuery = z.infer<typeof listAccessEventsQuerySchema>;
