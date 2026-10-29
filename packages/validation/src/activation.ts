import { z } from 'zod';

export const activateAccountSchema = z.object({
  token: z.string().trim().min(1).max(512),
  password: z.string().min(8).max(256),
  // z.literal(true), not z.boolean(): acceptance can never be implied by a missing field.
  acceptTerms: z.literal(true),
});

export type ActivateAccountRequest = z.infer<typeof activateAccountSchema>;
