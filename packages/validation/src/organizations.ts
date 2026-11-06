import { z } from 'zod';

/**
 * Validated against the runtime's actual IANA timezone database rather
 * than a hard-coded list, so it stays correct as the database updates —
 * see Organization.timezone's doc comment in schema.prisma. Changing this
 * value only changes interpretation/display of future local-time input;
 * it never rewrites already-stored UTC instants (see
 * OrganizationsService.updateSettings).
 */
export const ianaTimezoneSchema = z.string().refine(
  (value) => {
    try {
      return Intl.supportedValuesOf('timeZone').includes(value);
    } catch {
      return false;
    }
  },
  { message: 'Must be a valid IANA timezone identifier (e.g. America/Managua).' },
);

export const updateOrganizationSettingsSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    timezone: ianaTimezoneSchema.optional(),
    contactEmail: z.string().trim().email().max(254).nullable().optional(),
    contactPhone: z.string().trim().min(1).max(32).nullable().optional(),
    logoUrl: z.string().trim().url().max(2048).nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'No fields to update.' });

export type UpdateOrganizationSettingsRequest = z.infer<typeof updateOrganizationSettingsSchema>;

/**
 * Platform-super-admin-only: creates a brand-new organization plus its
 * first ORGANIZATION_ADMIN in one call — see ProvisioningService for why
 * the admin gets an activation link rather than a password.
 */
export const createOrganizationSchema = z.object({
  name: z.string().trim().min(1).max(200),
  timezone: ianaTimezoneSchema.optional(),
  adminFullName: z.string().trim().min(1).max(200),
  adminEmail: z
    .string()
    .trim()
    .email()
    .max(254)
    .transform((email) => email.toLowerCase()),
  adminAccountMode: z.enum(['NEW', 'EXISTING']).default('NEW'),
});

export type CreateOrganizationRequest = z.infer<typeof createOrganizationSchema>;

/**
 * Boundaries chosen to keep every field operationally meaningful — never
 * 0 (would make the feature unusable) and never unbounded (an admin
 * fat-fingering 999999 shouldn't be able to create passes valid for
 * decades). See docs/security.md "Policy change safety."
 */
export const updateOrganizationPolicySchema = z
  .object({
    maxInvitationDurationHours: z.number().int().min(1).max(168).optional(),
    maxFutureInvitationDays: z.number().int().min(1).max(90).optional(),
    allowResidentVehiclePlate: z.boolean().optional(),
    allowDayPass: z.boolean().optional(),
    maxActiveInvitationsPerResident: z.number().int().min(1).max(200).optional(),
    requireVisitorDocument: z.boolean().optional(),
    requireVisitorDateOfBirth: z.boolean().optional(),
    requireVisitorPhone: z.boolean().optional(),
    requireGateIdentityCheck: z.boolean().optional(),
    allowRecurringAccess: z.boolean().optional(),
    maxRecurringDurationDays: z.number().int().min(1).max(365).optional(),
    maxRecurringVisitsCap: z.number().int().min(1).max(10_000).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'No fields to update.' });

export type UpdateOrganizationPolicyRequest = z.infer<typeof updateOrganizationPolicySchema>;

export const invitationTokenSchema = z.object({ token: z.string().min(32).max(256) });

export const inviteAdministratorSchema = createOrganizationSchema.pick({
  adminEmail: true,
  adminFullName: true,
  adminAccountMode: true,
});
export type InviteAdministratorRequest = z.infer<typeof inviteAdministratorSchema>;

export const pilotMetricsQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(366).default(30),
});

export type PilotMetricsQuery = z.infer<typeof pilotMetricsQuerySchema>;
