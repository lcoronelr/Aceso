export type ActiveStatus = 'ACTIVE' | 'INACTIVE';
export type ResidentRelationshipType =
  'OWNER' | 'TENANT' | 'FAMILY_MEMBER' | 'AUTHORIZED_OCCUPANT' | 'OTHER';

export interface UnitDto {
  id: string;
  organizationId: string;
  code: string;
  displayName: string;
  building: string | null;
  floor: string | null;
  unitNumber: string | null;
  lotNumber: string | null;
  status: ActiveStatus;
  residentCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface UnitResidentSummaryDto {
  membershipId: string;
  userId: string;
  fullName: string;
  email: string;
  relationshipType: ResidentRelationshipType;
  isPrimary: boolean;
}

export interface UnitDetailDto extends UnitDto {
  residents: UnitResidentSummaryDto[];
}

export interface GateDto {
  id: string;
  organizationId: string;
  name: string;
  code: string;
  description: string | null;
  status: ActiveStatus;
  guardCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface GateGuardSummaryDto {
  membershipId: string;
  userId: string;
  fullName: string;
  email: string;
}

export interface GateDetailDto extends GateDto {
  guards: GateGuardSummaryDto[];
}

export interface UnitAssignmentSummaryDto {
  unitId: string;
  code: string;
  displayName: string;
  relationshipType: ResidentRelationshipType;
  isPrimary: boolean;
}

export interface ResidentMembershipDto {
  membershipId: string;
  userId: string;
  email: string;
  fullName: string;
  status: 'ACTIVE' | 'DISABLED';
  /** Whether this person has ever set their own password — false means they still need the activation link. */
  accountActivated: boolean;
  units: UnitAssignmentSummaryDto[];
  createdAt: string;
}

export interface GateAssignmentSummaryDto {
  gateId: string;
  code: string;
  name: string;
}

export interface GuardMembershipDto {
  membershipId: string;
  userId: string;
  email: string;
  fullName: string;
  status: 'ACTIVE' | 'DISABLED';
  /** Whether this person has ever set their own password — false means they still need the activation link. */
  accountActivated: boolean;
  gates: GateAssignmentSummaryDto[];
  createdAt: string;
}

export interface ActivationInfoDto {
  required: boolean;
  deliveryStatus?: 'PENDING' | 'SENT' | 'FAILED' | 'MANUAL' | 'DEVELOPMENT';
  deliveryError?: string | null;
  expiresAt?: string;
  /** Present whenever activation is required — see ProvisioningService.toActivationInfoDto. */
  activationUrl?: string;
}

export interface ProvisionResidentResponseDto {
  membership: ResidentMembershipDto;
  activation: ActivationInfoDto;
}

export interface ProvisionGuardResponseDto {
  membership: GuardMembershipDto;
  activation: ActivationInfoDto;
}

export interface MyUnitDto {
  unitId: string;
  organizationId: string;
  organizationName: string;
  /** IANA timezone, e.g. "America/Managua" — used to interpret invitation date/time input as organization-local wall-clock time. */
  organizationTimezone: string;
  code: string;
  displayName: string;
  relationshipType: ResidentRelationshipType;
  isPrimary: boolean;
  /** The community's limits, so the invitation form only offers what the API will accept. */
  invitationPolicy: ResidentInvitationPolicyDto;
}

/** The invitation-relevant subset of OrganizationPolicy, readable by residents. */
export interface ResidentInvitationPolicyDto {
  maxInvitationDurationHours: number;
  maxFutureInvitationDays: number;
  allowDayPass: boolean;
  allowRecurringAccess: boolean;
  allowResidentVehiclePlate: boolean;
  maxRecurringDurationDays: number;
  maxRecurringVisitsCap: number;
}

export interface MyGateDto {
  gateId: string;
  organizationId: string;
  organizationName: string;
  code: string;
  name: string;
}

export type ResidentImportRowError =
  | 'MISSING_UNIT_CODE'
  | 'MISSING_UNIT_NAME'
  | 'MISSING_RESIDENT_NAME'
  | 'MISSING_RESIDENT_EMAIL'
  | 'INVALID_EMAIL'
  | 'INVALID_RELATIONSHIP'
  | 'FIELD_TOO_LONG'
  | 'DUPLICATE_ROW'
  | 'UNIT_INACTIVE'
  | 'MEMBER_WITH_OTHER_ROLE'
  | 'MEMBERSHIP_DISABLED'
  | 'ACCOUNT_PENDING_ELSEWHERE'
  /** Someone else changed this home/resident during the import: re-run to finish it. */
  | 'CHANGED_DURING_IMPORT'
  /** The row's data was rejected by the database (e.g. a constraint). */
  | 'FAILED'
  /** Not attempted: the import stopped earlier because of a system error. */
  | 'NOT_PROCESSED';

export interface ResidentImportRowDto {
  /** 1-based line number in the uploaded file (the header is line 1). */
  line: number;
  unitCode: string;
  unitAction: 'CREATE' | 'EXISTS' | null;
  /** CREATE: new account; ADD: existing account joins; LINK: existing resident gets this home. */
  residentAction: 'CREATE' | 'ADD' | 'LINK' | 'ALREADY_LINKED' | null;
  /** ERROR rows may still have committed part of their work (see unitAction). */
  status: 'OK' | 'UNCHANGED' | 'ERROR';
  error?: ResidentImportRowError;
  /** New accounts only: whether the activation email went out now. */
  activationEmail?: 'SENT' | 'FAILED' | 'MANUAL' | 'NOT_SENT';
}

export interface ResidentImportResultDto {
  dryRun: boolean;
  /** Present when the file itself could not be read (no rows processed). */
  fileError?: 'MISSING_COLUMNS' | 'NO_ROWS' | 'TOO_MANY_ROWS';
  /**
   * Set when a system error (e.g. the database became unreachable) stopped
   * the import at this line. Earlier rows are reported as they committed;
   * this and later rows are NOT_PROCESSED. Re-running the file is safe.
   */
  stoppedAtLine?: number;
  totals: {
    rows: number;
    unitsCreated: number;
    residentsCreated: number;
    residentsAdded: number;
    linksCreated: number;
    unchanged: number;
    errors: number;
    notProcessed: number;
    /** New accounts that need an activation link (emailed or pending). */
    activationsNeeded: number;
    activationEmailsSent: number;
    activationEmailsFailed: number;
  };
  rows: ResidentImportRowDto[];
}
