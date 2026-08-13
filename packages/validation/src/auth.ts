import { z } from 'zod';

// Bounded length so a pathological input can't force excessive argon2/bcrypt
// work or huge payloads through the pipe before validation rejects it.
export const loginRequestSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(1).max(256),
});

export type LoginRequest = z.infer<typeof loginRequestSchema>;
