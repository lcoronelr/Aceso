import { z } from 'zod';
import { paginationQuerySchema } from './pagination.js';

export const listNotificationsQuerySchema = paginationQuerySchema.extend({
  unreadOnly: z.coerce.boolean().optional(),
  // e.g. VISITOR_ENTERED for the resident home's "recent arrivals".
  type: z
    .enum(['VISITOR_REGISTERED', 'VISITOR_ENTERED', 'VISITOR_EXITED', 'ACCESS_PASS_REVOKED'])
    .optional(),
});

export type ListNotificationsQuery = z.infer<typeof listNotificationsQuerySchema>;

/** Identifies the WhatsApp opt-in wording shown to residents; bump when it changes. */
export const WHATSAPP_CONSENT_VERSION = 'whatsapp-llegadas-2026-11-v1';

/**
 * One row per user (see NotificationPreference's schema.prisma doc
 * comment). `emailEnabled` was removed entirely — email is only used for
 * account activation and password recovery, which bypass this system.
 * Turning WhatsApp on requires a number (E.164, e.g. +50588881234) and
 * explicit consent to the wording versioned by WHATSAPP_CONSENT_VERSION.
 * Consent is recorded for the normalized number it accompanies; changing
 * to a different number without `whatsappConsent: true` turns WhatsApp off
 * (NotificationsService.updatePreferences).
 */
export const updateNotificationPreferencesSchema = z
  .object({
    inAppEnabled: z.boolean().optional(),
    visitorRegistered: z.boolean().optional(),
    visitorEntered: z.boolean().optional(),
    visitorExited: z.boolean().optional(),
    whatsappEnabled: z.boolean().optional(),
    whatsappPhone: z
      .string()
      .trim()
      .transform((value) => value.replace(/[\s()-]/g, ''))
      .pipe(z.string().regex(/^\+[1-9]\d{7,14}$/, 'Use international format, e.g. +50588881234.'))
      .optional(),
    whatsappConsent: z.literal(true).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'No fields to update.' })
  .refine((value) => value.whatsappEnabled !== true || value.whatsappConsent === true, {
    message: 'Consent is required to enable WhatsApp notifications.',
    path: ['whatsappConsent'],
  });

export type UpdateNotificationPreferencesRequest = z.infer<
  typeof updateNotificationPreferencesSchema
>;
