import { z } from 'zod';
import { paginationQuerySchema } from './pagination.js';

/**
 * Same normalization the existing free-text vehiclePlate fields already
 * use (createInvitationSchema, visitor-registration.ts) — uppercase,
 * trimmed, bounded — so a plate registered here recognizes the same way
 * a plate typed during invitation creation or visitor registration would.
 */
const plateSchema = z
  .string()
  .trim()
  .min(1)
  .max(20)
  .transform((value) => value.toUpperCase());

export const createVehicleSchema = z.object({
  plate: plateSchema,
  description: z.string().trim().max(200).optional(),
});

export type CreateVehicleRequest = z.infer<typeof createVehicleSchema>;

export const listVehiclesQuerySchema = paginationQuerySchema;

export type ListVehiclesQuery = z.infer<typeof listVehiclesQuerySchema>;

/**
 * A resident registers their own vehicle by unitId, not organizationId
 * directly — same shape as createInvitationSchema — since the resident
 * portal has no organization context of its own; ownership (and
 * therefore which organization the vehicle belongs to) is verified
 * server-side against an ACTIVE ResidentUnitMembership.
 */
export const registerMyVehicleSchema = z.object({
  unitId: z.string().trim().min(1),
  plate: plateSchema,
  description: z.string().trim().max(200).optional(),
});

export type RegisterMyVehicleRequest = z.infer<typeof registerMyVehicleSchema>;
