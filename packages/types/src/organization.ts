import type { ActivationInfoDto } from './residential.js';

export interface OrganizationSettingsDto {
  id: string;
  name: string;
  timezone: string;
  contactEmail: string | null;
  contactPhone: string | null;
  logoUrl: string | null;
}

export interface OrganizationPolicyDto {
  maxInvitationDurationHours: number;
  maxFutureInvitationDays: number;
  allowResidentVehiclePlate: boolean;
  allowDayPass: boolean;
  maxActiveInvitationsPerResident: number;
  requireVisitorDocument: boolean;
  requireVisitorDateOfBirth: boolean;
  requireVisitorPhone: boolean;
  requireGateIdentityCheck: boolean;
  allowRecurringAccess: boolean;
  maxRecurringDurationDays: number;
  maxRecurringVisitsCap: number;
}

export interface AdminDashboardSummaryDto {
  units: number;
  residents: number;
  gates: number;
  guards: number;
  activeInvitations: number;
  visitorsCurrentlyInside: number;
  entriesToday: number;
  deniedEntriesToday: number;
  setup: CommunitySetupDto;
}

/**
 * Setup progress, always computed from the live configuration (never
 * stored), so it cannot disagree with what the admin screens show.
 */
export interface CommunitySetupDto {
  /** Contact email or phone set: the privacy notice names it for data requests. */
  contactConfigured: boolean;
  activeGates: number;
  activeUnits: number;
  /** Active residents linked to an active home. */
  residentsLinked: number;
  /** ...of whom have activated their account (set a password). */
  residentsActivated: number;
  /** Active, activated guards assigned to at least one active gate. */
  guardsAssigned: number;
  invitationsCreated: number;
}

/** One row per organization in the platform super admin's cross-tenant board (GET /platform/organizations). */
export interface PlatformOrganizationSummaryDto {
  id: string;
  name: string;
  timezone: string;
  unitsCount: number;
  residentsCount: number;
  guardsCount: number;
  entriesToday: number;
}

/** Response for POST /platform/organizations — the new org plus its first admin's activation link. */
export interface CreateOrganizationResponseDto {
  organization: PlatformOrganizationSummaryDto;
  admin: { fullName: string; email: string };
  activation: ActivationInfoDto;
}

export interface AdministratorInvitationDto {
  membershipId: string;
  fullName: string;
  email: string;
  status: 'PENDING' | 'ACTIVATED' | 'EXPIRED' | 'REVOKED';
  deliveryStatus: 'PENDING' | 'SENT' | 'FAILED' | 'DEVELOPMENT' | null;
  deliveryError?: string | null;
  expiresAt: string | null;
  sentAt: string | null;
}
export interface AccountInvitationDto {
  organizationId: string;
  organizationName: string;
  email: string;
  requiresPassword: boolean;
}
