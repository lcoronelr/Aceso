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

/**
 * One row per user (see NotificationPreference's schema.prisma doc
 * comment) — deliberately no `whatsappEnabled` field yet: WHATSAPP is
 * architected-only for now (see docs/product.md "Notifications"), so
 * exposing a toggle for it would promise a delivery channel that doesn't
 * exist yet. `emailEnabled` was removed entirely (not just defaulted
 * off) — email is no longer a notification channel at all, only used
 * for account activation, which bypasses this preference system.
 */
export const updateNotificationPreferencesSchema = z
  .object({
    inAppEnabled: z.boolean().optional(),
    visitorRegistered: z.boolean().optional(),
    visitorEntered: z.boolean().optional(),
    visitorExited: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'No fields to update.' });

export type UpdateNotificationPreferencesRequest = z.infer<
  typeof updateNotificationPreferencesSchema
>;
