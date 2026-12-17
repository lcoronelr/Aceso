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
  deliveryStatus: 'PENDING' | 'SENT' | 'FAILED' | 'MANUAL' | 'DEVELOPMENT' | null;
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

/**
 * Pilot measurements for one community over a period: aggregate counts
 * only, never names, documents, or contact details.
 */
export interface PilotMetricsDto {
  from: string;
  to: string;
  invitations: {
    created: number;
    /** Visitor completed registration (got a pass). */
    registered: number;
    revoked: number;
    /** Expired without the visitor registering. */
    expiredUnregistered: number;
    /** Median minutes from creation to visitor registration. */
    medianMinutesToRegister: number | null;
  };
  entries: {
    confirmed: number;
    denied: number;
    deniedByReason: Record<string, number>;
  };
  notifications: {
    inApp: number;
    /** Accepted by Meta for processing — not confirmed delivery to the phone. */
    whatsappAccepted: number;
    whatsappFailed: number;
    /** Outcome ambiguous (e.g. timeout after sending); not resent, needs review. */
    whatsappUnknown: number;
    /** Not sent because authorization or consent no longer held. */
    whatsappCancelled: number;
    whatsappFailedByCode: Record<string, number>;
  };
  support: {
    /** Unused, unexpired activation links (residents/guards who have not set a password). */
    activationsPending: number;
    /** Links that expired unused during the period. */
    activationsExpired: number;
    activationEmailFailures: number;
    importsRun: number;
    importRowErrors: number;
  };
}
