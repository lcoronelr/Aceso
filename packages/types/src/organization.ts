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
}
