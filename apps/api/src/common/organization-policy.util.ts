import type { PrismaService } from '../prisma/prisma.service.js';

/**
 * The full merged policy shape — invitation limits (Phase 4), visitor
 * registration requirements (Phase 5), and gate-security requirements
 * (Phase 6) together, since InvitationsService, VisitorRegistrationService,
 * and SecurityService all need to resolve the same underlying
 * OrganizationPolicy row. Extracted here (rather than duplicated as a
 * private DEFAULT_POLICY constant in each service, as Phase 4 originally
 * did) so the defaults are declared exactly once.
 */
export interface ResolvedOrganizationPolicy {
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

/**
 * Mirrors OrganizationPolicy's column defaults exactly. Used whenever an
 * organization has no policy row yet (no admin UI creates one — see
 * schema.prisma's OrganizationPolicy doc comment), so neither invitation
 * creation nor visitor registration nor gate security ever depends on a
 * policy row existing.
 */
export const DEFAULT_ORGANIZATION_POLICY: ResolvedOrganizationPolicy = {
  maxInvitationDurationHours: 24,
  maxFutureInvitationDays: 14,
  allowResidentVehiclePlate: true,
  allowDayPass: true,
  maxActiveInvitationsPerResident: 20,
  requireVisitorDocument: true,
  requireVisitorDateOfBirth: false,
  requireVisitorPhone: false,
  requireGateIdentityCheck: true,
  allowRecurringAccess: true,
  maxRecurringDurationDays: 90,
  maxRecurringVisitsCap: 500,
};

export async function resolveOrganizationPolicy(
  prisma: PrismaService,
  organizationId: string,
): Promise<ResolvedOrganizationPolicy> {
  const policy = await prisma.organizationPolicy.findUnique({ where: { organizationId } });
  return policy ?? DEFAULT_ORGANIZATION_POLICY;
}
