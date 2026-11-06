import type {
  AccessEventDto,
  AccessPassSummaryDto,
  ActivationInfoDto,
  AdminDashboardSummaryDto,
  AuditEventDto,
  AuthenticatedUserDto,
  CreateInvitationResponseDto,
  CreateOrganizationResponseDto,
  CurrentVisitorDto,
  EntryConfirmationResultDto,
  GateDetailDto,
  GateDto,
  GuardMembershipDto,
  InvitationDto,
  LoginResponseDto,
  MyGateDto,
  MyUnitDto,
  NotificationDto,
  NotificationPreferencesDto,
  OrganizationPolicyDto,
  OrganizationSettingsDto,
  PaginatedDto,
  PassResolveResponseDto,
  PlatformOrganizationSummaryDto,
  ProvisionGuardResponseDto,
  ProvisionResidentResponseDto,
  RegisterVisitorResponseDto,
  ResidentMembershipDto,
  ScanResultDto,
  TokenResolveResponseDto,
  UnitDetailDto,
  UnitDto,
  UnreadNotificationCountDto,
  VisitorDetailDto,
  VisitorDto,
  MyVehicleDto,
  VehicleDetailDto,
  VehicleDto,
} from '@acceso/types';
import { apiFetch, setAccessToken } from './api';

export interface ListParams {
  page?: number;
  limit?: number;
  search?: string;
  status?: string;
}

function toQuery(params: ListParams = {}): string {
  const query = new URLSearchParams();
  if (params.page) query.set('page', String(params.page));
  if (params.limit) query.set('limit', String(params.limit));
  if (params.search) query.set('search', params.search);
  if (params.status) query.set('status', params.status);
  const qs = query.toString();
  return qs ? `?${qs}` : '';
}

// ---- Auth ----

export async function login(email: string, password: string): Promise<LoginResponseDto> {
  const result = await apiFetch<LoginResponseDto>('/auth/login', {
    method: 'POST',
    body: { email, password },
  });
  setAccessToken(result.accessToken);
  return result;
}

export async function logout(): Promise<void> {
  await apiFetch('/auth/logout', { method: 'POST' });
  setAccessToken(null);
}

export async function getMe(): Promise<AuthenticatedUserDto> {
  return apiFetch<AuthenticatedUserDto>('/auth/me');
}

export async function activateAccount(token: string, password: string): Promise<void> {
  // Only callable once the terms checkbox is ticked (the API rejects anything but true).
  await apiFetch('/auth/activate', {
    method: 'POST',
    body: { token, password, acceptTerms: true },
  });
}

// ---- Units ----

export function listUnits(organizationId: string, params?: ListParams) {
  return apiFetch<PaginatedDto<UnitDto>>(
    `/organizations/${organizationId}/units${toQuery(params)}`,
  );
}

export function getUnit(organizationId: string, unitId: string) {
  return apiFetch<UnitDetailDto>(`/organizations/${organizationId}/units/${unitId}`);
}

export function createUnit(
  organizationId: string,
  body: { code: string; displayName: string; building?: string; floor?: string },
) {
  return apiFetch<UnitDto>(`/organizations/${organizationId}/units`, { method: 'POST', body });
}

export function updateUnit(organizationId: string, unitId: string, body: Record<string, unknown>) {
  return apiFetch<UnitDto>(`/organizations/${organizationId}/units/${unitId}`, {
    method: 'PATCH',
    body,
  });
}

export function assignResidentToUnit(
  organizationId: string,
  unitId: string,
  body: { membershipId: string; relationshipType: string; isPrimary?: boolean },
) {
  return apiFetch<ResidentMembershipDto>(
    `/organizations/${organizationId}/units/${unitId}/residents`,
    { method: 'POST', body },
  );
}

export function removeResidentFromUnit(
  organizationId: string,
  unitId: string,
  membershipId: string,
) {
  return apiFetch<void>(
    `/organizations/${organizationId}/units/${unitId}/residents/${membershipId}`,
    {
      method: 'DELETE',
    },
  );
}

// ---- Gates ----

export function listGates(organizationId: string, params?: ListParams) {
  return apiFetch<PaginatedDto<GateDto>>(
    `/organizations/${organizationId}/gates${toQuery(params)}`,
  );
}

export function getGate(organizationId: string, gateId: string) {
  return apiFetch<GateDetailDto>(`/organizations/${organizationId}/gates/${gateId}`);
}

export function createGate(
  organizationId: string,
  body: { code: string; name: string; description?: string },
) {
  return apiFetch<GateDto>(`/organizations/${organizationId}/gates`, { method: 'POST', body });
}

export function updateGate(organizationId: string, gateId: string, body: Record<string, unknown>) {
  return apiFetch<GateDto>(`/organizations/${organizationId}/gates/${gateId}`, {
    method: 'PATCH',
    body,
  });
}

export function assignGuardToGate(organizationId: string, gateId: string, membershipId: string) {
  return apiFetch<GuardMembershipDto>(`/organizations/${organizationId}/gates/${gateId}/guards`, {
    method: 'POST',
    body: { membershipId },
  });
}

export function removeGuardFromGate(organizationId: string, gateId: string, membershipId: string) {
  return apiFetch<void>(`/organizations/${organizationId}/gates/${gateId}/guards/${membershipId}`, {
    method: 'DELETE',
  });
}

// ---- Residents ----

export function listResidents(organizationId: string, params?: ListParams) {
  return apiFetch<PaginatedDto<ResidentMembershipDto>>(
    `/organizations/${organizationId}/residents${toQuery(params)}`,
  );
}

export function getResident(organizationId: string, membershipId: string) {
  return apiFetch<ResidentMembershipDto>(
    `/organizations/${organizationId}/residents/${membershipId}`,
  );
}

export function provisionResident(
  organizationId: string,
  body: {
    email: string;
    fullName: string;
    unitId?: string;
    relationshipType?: string;
    isPrimary?: boolean;
  },
) {
  return apiFetch<ProvisionResidentResponseDto>(`/organizations/${organizationId}/residents`, {
    method: 'POST',
    body,
  });
}

export function updateResidentStatus(
  organizationId: string,
  membershipId: string,
  status: 'ACTIVE' | 'DISABLED',
) {
  return apiFetch<ResidentMembershipDto>(
    `/organizations/${organizationId}/residents/${membershipId}`,
    {
      method: 'PATCH',
      body: { status },
    },
  );
}

export function resendResidentActivation(organizationId: string, membershipId: string) {
  return apiFetch<ActivationInfoDto>(
    `/organizations/${organizationId}/residents/${membershipId}/resend-activation`,
    { method: 'POST' },
  );
}

// ---- Visitors ----

export function listVisitors(organizationId: string, params?: ListParams) {
  return apiFetch<PaginatedDto<VisitorDto>>(
    `/organizations/${organizationId}/visitors${toQuery(params)}`,
  );
}

export function getVisitor(organizationId: string, visitorId: string) {
  return apiFetch<VisitorDetailDto>(`/organizations/${organizationId}/visitors/${visitorId}`);
}

export function updateVisitorStatus(
  organizationId: string,
  visitorId: string,
  status: 'ACTIVE' | 'BLOCKED',
) {
  return apiFetch<VisitorDetailDto>(`/organizations/${organizationId}/visitors/${visitorId}`, {
    method: 'PATCH',
    body: { status },
  });
}

// ---- Vehicles ----

export function listVehicles(organizationId: string, params?: ListParams) {
  return apiFetch<PaginatedDto<VehicleDto>>(
    `/organizations/${organizationId}/vehicles${toQuery(params)}`,
  );
}

export function createVehicle(
  organizationId: string,
  body: { plate: string; description?: string },
) {
  return apiFetch<VehicleDto>(`/organizations/${organizationId}/vehicles`, {
    method: 'POST',
    body,
  });
}

export function getVehicle(organizationId: string, vehicleId: string) {
  return apiFetch<VehicleDetailDto>(`/organizations/${organizationId}/vehicles/${vehicleId}`);
}

// ---- Guards ----

export function listGuards(organizationId: string, params?: ListParams) {
  return apiFetch<PaginatedDto<GuardMembershipDto>>(
    `/organizations/${organizationId}/guards${toQuery(params)}`,
  );
}

export function getGuard(organizationId: string, membershipId: string) {
  return apiFetch<GuardMembershipDto>(`/organizations/${organizationId}/guards/${membershipId}`);
}

export function provisionGuard(
  organizationId: string,
  body: { email: string; fullName: string; gateId?: string },
) {
  return apiFetch<ProvisionGuardResponseDto>(`/organizations/${organizationId}/guards`, {
    method: 'POST',
    body,
  });
}

export function updateGuardStatus(
  organizationId: string,
  membershipId: string,
  status: 'ACTIVE' | 'DISABLED',
) {
  return apiFetch<GuardMembershipDto>(`/organizations/${organizationId}/guards/${membershipId}`, {
    method: 'PATCH',
    body: { status },
  });
}

export function resendGuardActivation(organizationId: string, membershipId: string) {
  return apiFetch<ActivationInfoDto>(
    `/organizations/${organizationId}/guards/${membershipId}/resend-activation`,
    { method: 'POST' },
  );
}

// ---- Me ----

export function getMyUnits() {
  return apiFetch<MyUnitDto[]>('/me/units');
}

export function getMyGates() {
  return apiFetch<MyGateDto[]>('/me/gates');
}

export function getMyVehicles() {
  return apiFetch<MyVehicleDto[]>('/me/vehicles');
}

export function registerMyVehicle(body: { unitId: string; plate: string; description?: string }) {
  return apiFetch<MyVehicleDto>('/me/vehicles', { method: 'POST', body });
}

// ---- Invitations ----

export function listInvitations(params?: ListParams) {
  return apiFetch<PaginatedDto<InvitationDto>>(`/me/invitations${toQuery(params)}`);
}

export function getInvitation(invitationId: string) {
  return apiFetch<InvitationDto>(`/me/invitations/${invitationId}`);
}

export function createInvitation(body: {
  unitId: string;
  visitorName: string;
  visitorPhone?: string;
  vehiclePlate?: string;
  type: 'SINGLE_USE' | 'DAY_PASS' | 'RECURRING';
  validFrom: string;
  validUntil: string;
  recurrence?: { daysOfWeek: number[]; startTime: string; endTime: string; maxVisits?: number };
}) {
  return apiFetch<CreateInvitationResponseDto>('/me/invitations', { method: 'POST', body });
}

export function revokeInvitation(invitationId: string, reason?: string) {
  return apiFetch<InvitationDto>(`/me/invitations/${invitationId}/revoke`, {
    method: 'POST',
    body: reason ? { reason } : {},
  });
}

/** Public — no account required. Resolves a shared invitation token. */
export function resolveInvitationToken(token: string) {
  return apiFetch<TokenResolveResponseDto>(`/invitations/resolve/${encodeURIComponent(token)}`);
}

/**
 * The resident who created the invitation revokes the resulting access
 * pass — the invitation itself is no longer revocable once registered.
 */
export function revokeAccessPass(invitationId: string, reason?: string) {
  return apiFetch<AccessPassSummaryDto>(`/me/invitations/${invitationId}/pass/revoke`, {
    method: 'POST',
    body: reason ? { reason } : {},
  });
}

// ---- Visitor registration & access passes ----

/** Public — token-authenticated. Completes registration for a pending invitation. */
export function registerVisitor(
  invitationToken: string,
  body: {
    fullName: string;
    documentType?: 'CEDULA' | 'PASSPORT' | 'RESIDENCY_DOCUMENT' | 'OTHER';
    documentNumber?: string;
    dateOfBirth?: string;
    phone?: string;
    vehiclePlate?: string;
    consentAccepted: true;
  },
) {
  return apiFetch<RegisterVisitorResponseDto>(
    `/invitations/${encodeURIComponent(invitationToken)}/register`,
    { method: 'POST', body },
  );
}

/** Public — no account required. Resolves an access-pass token for the QR/pass view. */
export function resolveAccessPassToken(token: string) {
  return apiFetch<PassResolveResponseDto>(`/access-passes/resolve/${encodeURIComponent(token)}`);
}

// ---- Security (guard scanning) ----

/** Read-only — never redeems the pass. See docs/security.md "Scan does not redeem." */
export function scanGate(gateId: string, token: string) {
  return apiFetch<ScanResultDto>(`/security/gates/${gateId}/scan`, {
    method: 'POST',
    body: { token },
    timeoutMs: 15_000,
  });
}

export function confirmGateEntry(
  gateId: string,
  body: {
    token: string;
    identityCheck?: 'MATCHED' | 'MISMATCH' | 'NOT_PRESENTED';
    reject?: true;
    idempotencyKey: string;
  },
) {
  return apiFetch<EntryConfirmationResultDto>(`/security/gates/${gateId}/entries`, {
    method: 'POST',
    body,
    timeoutMs: 15_000,
  });
}

export interface GateEventsParams extends ListParams {
  from?: string;
  to?: string;
}

/** Guard-facing entry log — server always forces gateId (this gate only) and eventType=ENTRY. */
export function listGateEvents(gateId: string, params?: GateEventsParams) {
  const query = new URLSearchParams();
  if (params?.page) query.set('page', String(params.page));
  if (params?.limit) query.set('limit', String(params.limit));
  if (params?.from) query.set('from', params.from);
  if (params?.to) query.set('to', params.to);
  const qs = query.toString();
  return apiFetch<PaginatedDto<AccessEventDto>>(
    `/security/gates/${gateId}/events${qs ? `?${qs}` : ''}`,
  );
}

// ---- Admin access log ----

export interface AccessLogParams extends ListParams {
  gateId?: string;
  eventType?: string;
  unitId?: string;
  from?: string;
  to?: string;
}

export function listAccessEvents(organizationId: string, params?: AccessLogParams) {
  const query = new URLSearchParams();
  if (params?.page) query.set('page', String(params.page));
  if (params?.limit) query.set('limit', String(params.limit));
  if (params?.search) query.set('search', params.search);
  if (params?.gateId) query.set('gateId', params.gateId);
  if (params?.eventType) query.set('eventType', params.eventType);
  if (params?.unitId) query.set('unitId', params.unitId);
  if (params?.from) query.set('from', params.from);
  if (params?.to) query.set('to', params.to);
  const qs = query.toString();
  return apiFetch<PaginatedDto<AccessEventDto>>(
    `/organizations/${organizationId}/access${qs ? `?${qs}` : ''}`,
  );
}

export function getCurrentVisitors(organizationId: string) {
  return apiFetch<CurrentVisitorDto[]>(`/organizations/${organizationId}/access/current`);
}

// ---- Admin audit log ----

export interface AuditLogParams extends ListParams {
  action?: string;
}

export function listAuditEvents(organizationId: string, params?: AuditLogParams) {
  const query = new URLSearchParams();
  if (params?.page) query.set('page', String(params.page));
  if (params?.limit) query.set('limit', String(params.limit));
  if (params?.action) query.set('action', params.action);
  const qs = query.toString();
  return apiFetch<PaginatedDto<AuditEventDto>>(
    `/organizations/${organizationId}/audit${qs ? `?${qs}` : ''}`,
  );
}

// ---- Admin dashboard ----

export function getAdminDashboardSummary(organizationId: string) {
  return apiFetch<AdminDashboardSummaryDto>(`/organizations/${organizationId}/dashboard`);
}

// ---- Organization settings & policy ----

export function getOrganizationSettings(organizationId: string) {
  return apiFetch<OrganizationSettingsDto>(`/organizations/${organizationId}/settings`);
}

export function updateOrganizationSettings(
  organizationId: string,
  body: Partial<Omit<OrganizationSettingsDto, 'id'>>,
) {
  return apiFetch<OrganizationSettingsDto>(`/organizations/${organizationId}/settings`, {
    method: 'PATCH',
    body,
  });
}

export function getOrganizationPolicy(organizationId: string) {
  return apiFetch<OrganizationPolicyDto>(`/organizations/${organizationId}/policy`);
}

export function updateOrganizationPolicy(
  organizationId: string,
  body: Partial<OrganizationPolicyDto>,
) {
  return apiFetch<OrganizationPolicyDto>(`/organizations/${organizationId}/policy`, {
    method: 'PATCH',
    body,
  });
}

// ---- Notifications ----

export function listNotifications(
  params?: ListParams & { unreadOnly?: boolean; type?: NotificationDto['type'] },
) {
  const query = new URLSearchParams();
  if (params?.page) query.set('page', String(params.page));
  if (params?.limit) query.set('limit', String(params.limit));
  if (params?.unreadOnly) query.set('unreadOnly', 'true');
  if (params?.type) query.set('type', params.type);
  const qs = query.toString();
  return apiFetch<PaginatedDto<NotificationDto>>(`/me/notifications${qs ? `?${qs}` : ''}`);
}

export function getUnreadNotificationCount() {
  return apiFetch<UnreadNotificationCountDto>('/me/notifications/unread-count');
}

export function markNotificationRead(notificationId: string) {
  return apiFetch<{ success: true }>(`/me/notifications/${notificationId}/read`, {
    method: 'POST',
  });
}

export function markAllNotificationsRead() {
  return apiFetch<{ success: true }>('/me/notifications/read-all', { method: 'POST' });
}

export function getNotificationPreferences() {
  return apiFetch<NotificationPreferencesDto>('/me/notifications/preferences');
}

export function updateNotificationPreferences(
  body: Partial<
    Pick<
      NotificationPreferencesDto,
      'inAppEnabled' | 'visitorRegistered' | 'visitorEntered' | 'whatsappEnabled'
    >
  > & { whatsappPhone?: string; whatsappConsent?: true },
) {
  return apiFetch<NotificationPreferencesDto>('/me/notifications/preferences', {
    method: 'PATCH',
    body,
  });
}

// ---- Platform super admin (cross-organization, read-only) ----

export function listPlatformOrganizations() {
  return apiFetch<PlatformOrganizationSummaryDto[]>('/platform/organizations');
}

export function createPlatformOrganization(body: {
  name: string;
  timezone?: string;
  adminFullName: string;
  adminEmail: string;
  adminAccountMode?: 'NEW' | 'EXISTING';
}) {
  return apiFetch<CreateOrganizationResponseDto>('/platform/organizations', {
    method: 'POST',
    body,
  });
}

export function getPlatformOrganizationDashboard(organizationId: string) {
  return apiFetch<AdminDashboardSummaryDto>(`/platform/organizations/${organizationId}/dashboard`);
}

export function listPlatformOrganizationUnits(organizationId: string, params?: ListParams) {
  return apiFetch<PaginatedDto<UnitDto>>(
    `/platform/organizations/${organizationId}/units${toQuery(params)}`,
  );
}

export function listPlatformOrganizationAccess(organizationId: string, params?: AccessLogParams) {
  const query = new URLSearchParams();
  if (params?.page) query.set('page', String(params.page));
  if (params?.limit) query.set('limit', String(params.limit));
  if (params?.search) query.set('search', params.search);
  if (params?.gateId) query.set('gateId', params.gateId);
  if (params?.eventType) query.set('eventType', params.eventType);
  if (params?.unitId) query.set('unitId', params.unitId);
  if (params?.from) query.set('from', params.from);
  if (params?.to) query.set('to', params.to);
  const qs = query.toString();
  return apiFetch<PaginatedDto<AccessEventDto>>(
    `/platform/organizations/${organizationId}/access${qs ? `?${qs}` : ''}`,
  );
}

export function getPlatformOrganizationCurrentVisitors(organizationId: string) {
  return apiFetch<CurrentVisitorDto[]>(`/platform/organizations/${organizationId}/access/current`);
}

export function inspectAccountInvitation(token: string) {
  return apiFetch<import('@acceso/types').AccountInvitationDto>('/auth/invitation', {
    method: 'POST',
    body: { token },
  });
}
export function acceptAccountInvitation(token: string) {
  return apiFetch<void>('/auth/accept-invitation', { method: 'POST', body: { token } });
}
export function listAdministratorInvitations(organizationId: string) {
  return apiFetch<import('@acceso/types').AdministratorInvitationDto[]>(
    `/platform/organizations/${organizationId}/administrators`,
  );
}
export function manageAdministratorInvitation(
  organizationId: string,
  membershipId: string,
  action: 'resend' | 'revoke',
) {
  return apiFetch<import('@acceso/types').ActivationInfoDto>(
    `/platform/organizations/${organizationId}/administrators/${membershipId}/${action}`,
    { method: 'POST' },
  );
}
export function inviteAdministrator(
  organizationId: string,
  body: { adminEmail: string; adminFullName: string; adminAccountMode: 'NEW' | 'EXISTING' },
) {
  return apiFetch<import('@acceso/types').ActivationInfoDto>(
    `/platform/organizations/${organizationId}/administrators`,
    { method: 'POST', body },
  );
}
export function getEmailStatus() {
  return apiFetch<{ mode: 'RESEND' | 'DEVELOPMENT'; sender: string | null }>(
    '/platform/organizations/email-status',
  );
}

// ---- Password recovery ----
export function requestPasswordReset(email: string): Promise<void> {
  return apiFetch('/auth/password-reset/request', { method: 'POST', body: { email } });
}
export function inspectPasswordReset(token: string) {
  return apiFetch<import('@acceso/types').PasswordResetInspectResponseDto>(
    '/auth/password-reset/inspect',
    { method: 'POST', body: { token } },
  );
}
export function completePasswordReset(token: string, password: string): Promise<void> {
  return apiFetch('/auth/password-reset/complete', {
    method: 'POST',
    body: { token, password },
  });
}

// ---- Resident CSV import ----
export function importResidents(
  organizationId: string,
  body: { csv: string; dryRun: boolean; sendActivationEmails: boolean },
) {
  return apiFetch<import('@acceso/types').ResidentImportResultDto>(
    `/organizations/${organizationId}/residents/import`,
    // Applying up to 500 rows (and optional emails) can take a while.
    { method: 'POST', body, timeoutMs: 120_000 },
  );
}

export function getPilotMetrics(organizationId: string, days = 30) {
  return apiFetch<import('@acceso/types').PilotMetricsDto>(
    `/platform/organizations/${organizationId}/metrics?days=${days}`,
  );
}

// ---- Gate: no-QR pass lookup ----
export function listGateUnits(gateId: string) {
  return apiFetch<import('@acceso/types').GateUnitOptionDto[]>(`/security/gates/${gateId}/units`);
}
export function lookupGatePasses(gateId: string, body: { unitId: string; visitorName: string }) {
  return apiFetch<import('@acceso/types').PassLookupCandidateDto[]>(
    `/security/gates/${gateId}/lookup`,
    { method: 'POST', body, timeoutMs: 15_000 },
  );
}
export function confirmManualGateEntry(
  gateId: string,
  body: {
    accessPassId: string;
    identityCheck: 'MATCHED' | 'MISMATCH' | 'NOT_PRESENTED';
    reason: import('@acceso/types').ManualEntryReason;
    idempotencyKey: string;
  },
) {
  return apiFetch<EntryConfirmationResultDto>(`/security/gates/${gateId}/manual-entries`, {
    method: 'POST',
    body,
    timeoutMs: 15_000,
  });
}
