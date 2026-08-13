import { z } from 'zod';

export const documentTypeSchema = z.enum(['CEDULA', 'PASSPORT', 'RESIDENCY_DOCUMENT', 'OTHER']);

/**
 * Which fields are actually required is policy-driven
 * (OrganizationPolicy.requireVisitor*), not fixed here — this schema
 * only validates the *shape* of whatever was submitted. Server-side
 * policy enforcement happens in VisitorRegistrationService, after this
 * pipe. See docs/api.md.
 */
export const registerVisitorSchema = z
  .object({
    fullName: z.string().trim().min(1).max(200),
    documentType: documentTypeSchema.optional(),
    documentNumber: z.string().trim().min(1).max(50).optional(),
    // Plain YYYY-MM-DD — a visitor's date of birth has no time-of-day or
    // timezone component worth carrying, unlike validFrom/validUntil.
    dateOfBirth: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected a YYYY-MM-DD date.')
      .optional(),
    phone: z.string().trim().min(1).max(30).optional(),
    vehiclePlate: z
      .string()
      .trim()
      .min(1)
      .max(20)
      .transform((value) => value.toUpperCase())
      .optional(),
    // Must be explicitly true — omitting it or sending false both fail
    // validation, so consent can never be implied by a missing field.
    consentAccepted: z.literal(true),
  })
  .refine((value) => !value.documentNumber || value.documentType, {
    message: 'documentType is required when documentNumber is provided.',
    path: ['documentType'],
  });

export type RegisterVisitorRequest = z.infer<typeof registerVisitorSchema>;

export const revokeAccessPassSchema = z.object({
  reason: z.string().trim().min(1).max(500).optional(),
});

export type RevokeAccessPassRequest = z.infer<typeof revokeAccessPassSchema>;
