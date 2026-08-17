import { z } from 'zod';
import { paginationQuerySchema } from './pagination.js';

export const listNotificationsQuerySchema = paginationQuerySchema.extend({
  unreadOnly: z.coerce.boolean().optional(),
});

export type ListNotificationsQuery = z.infer<typeof listNotificationsQuerySchema>;

/**
 * One row per user (see NotificationPreference's schema.prisma doc
 * comment) — deliberately no `whatsappEnabled` field: WHATSAPP is
 * architected-only in Phase 7 (see docs/product.md "Notifications"), so
 * exposing a toggle for it would promise a delivery channel that doesn't
 * exist yet.
 */
export const updateNotificationPreferencesSchema = z
  .object({
    inAppEnabled: z.boolean().optional(),
    emailEnabled: z.boolean().optional(),
    visitorRegistered: z.boolean().optional(),
    visitorEntered: z.boolean().optional(),
    visitorExited: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'No fields to update.' });

export type UpdateNotificationPreferencesRequest = z.infer<
  typeof updateNotificationPreferencesSchema
>;
