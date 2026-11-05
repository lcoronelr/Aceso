import { z } from 'zod';

// Bounded length so a pathological input can't force excessive argon2/bcrypt
// work or huge payloads through the pipe before validation rejects it.
export const loginRequestSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(1).max(256),
});

export type LoginRequest = z.infer<typeof loginRequestSchema>;

// Same bounds as account activation (see activation.ts).
export const passwordResetRequestSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
});

export const passwordResetTokenSchema = z.object({
  token: z.string().trim().min(1).max(512),
});

export const passwordResetCompleteSchema = passwordResetTokenSchema.extend({
  password: z.string().min(8).max(256),
});

export type PasswordResetRequest = z.infer<typeof passwordResetRequestSchema>;
export type PasswordResetComplete = z.infer<typeof passwordResetCompleteSchema>;
