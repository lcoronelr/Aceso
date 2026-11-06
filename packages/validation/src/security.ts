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

/**
 * No-QR fallback, step 1: find today's usable pass. Both the home and part
 * of the visitor's name are required, so a guard can never list every
 * visitor of a community or a home.
 */
export const passLookupSchema = z.object({
  unitId: z.string().trim().min(1).max(64),
  visitorName: z.string().trim().min(2).max(100),
});

export type PassLookupRequest = z.infer<typeof passLookupSchema>;

export const manualEntryReasonSchema = z.enum(['PHONE_UNAVAILABLE', 'QR_UNREADABLE', 'OTHER']);

/**
 * No-QR fallback, step 2: confirm entry for a pass found by lookup. The
 * pass the resident issued remains the authorization basis; because the QR
 * was not presented, the identity check is mandatory whatever the
 * community's policy (only MATCHED admits).
 */
export const manualEntrySchema = z.object({
  accessPassId: z.string().trim().min(1).max(64),
  identityCheck: identityCheckResultSchema,
  reason: manualEntryReasonSchema,
  idempotencyKey: idempotencyKeySchema,
});

export type ManualEntryRequest = z.infer<typeof manualEntrySchema>;

export const listAccessEventsQuerySchema = paginationQuerySchema.extend({
  gateId: z.string().trim().min(1).optional(),
  eventType: z.enum(['ENTRY', 'EXIT', 'DENIED', 'MANUAL_ENTRY', 'MANUAL_EXIT']).optional(),
  unitId: z.string().trim().min(1).optional(),
  visitorId: z.string().trim().min(1).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
});

export type ListAccessEventsQuery = z.infer<typeof listAccessEventsQuerySchema>;
