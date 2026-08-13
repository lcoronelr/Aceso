import { z } from 'zod';

export const activateAccountSchema = z.object({
  token: z.string().trim().min(1).max(512),
  password: z.string().min(8).max(256),
});

export type ActivateAccountRequest = z.infer<typeof activateAccountSchema>;
