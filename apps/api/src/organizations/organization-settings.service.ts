import { Injectable } from '@nestjs/common';
import type {
  UpdateOrganizationPolicyRequest,
  UpdateOrganizationSettingsRequest,
} from '@acceso/validation';
import type {
  AdminDashboardSummaryDto,
  OrganizationPolicyDto,
  OrganizationSettingsDto,
} from '@acceso/types';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { AccessService } from '../access/access.service.js';
import {
  DEFAULT_ORGANIZATION_POLICY,
  resolveOrganizationPolicy,
} from '../common/organization-policy.util.js';
import { startOfTodayUtc } from '../common/timezone.util.js';

interface ActorContext {
  userId: string;
  ipAddress?: string | null;
  requestId?: string | null;
}

/**
 * General organization settings (name, timezone, contact info) and the
 * OrganizationPolicy invitation/visitor/security knobs, both admin-only
 * for the caller's own organization (enforced by OrganizationRolesGuard
 * at the controller, not here — see docs/security.md "Authorization").
 *
 * Deliberately excludes anything from Organization that isn't display
 * metadata: id, tenant ownership, and platform-level configuration are
 * never accepted as update input (there is no `id` field in either
 * request schema) — see UpdateOrganizationSettingsRequest.
 */
@Injectable()
export class OrganizationSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly accessService: AccessService,
  ) {}

  /**
   * Operational snapshot for /admin — deliberately only counts, never row
   * dumps (see Phase 7 spec's "avoid vanity analytics" / "no unbounded
   * queries"). "Currently inside" is delegated to AccessService's own
   * DISTINCT ON query rather than re-derived here, so there is exactly
   * one implementation of that logic in the codebase. "Today" is
   * computed in the organization's own timezone, not UTC or the
   * server's — see startOfTodayUtc.
   */
  async getDashboardSummary(organizationId: string): Promise<AdminDashboardSummaryDto> {
    const organization = await this.prisma.organization.findUniqueOrThrow({
      where: { id: organizationId },
      select: { timezone: true, contactEmail: true, contactPhone: true },
    });
    const todayStart = startOfTodayUtc(organization.timezone);
    const now = new Date();

    const [
      units,
      residents,
      gates,
      guards,
      activeInvitations,
      currentlyInside,
      entriesToday,
      deniedEntriesToday,
      setup,
    ] = await Promise.all([
      this.prisma.unit.count({ where: { organizationId } }),
      this.prisma.organizationMembership.count({ where: { organizationId, role: 'RESIDENT' } }),
      this.prisma.gate.count({ where: { organizationId } }),
      this.prisma.organizationMembership.count({
        where: { organizationId, role: 'SECURITY_GUARD' },
      }),
      this.prisma.invitation.count({
        where: {
          organizationId,
          status: { in: ['PENDING_REGISTRATION', 'REGISTERED'] },
          revokedAt: null,
          validUntil: { gte: now },
        },
      }),
      this.accessService.currentVisitors(organizationId),
      this.prisma.accessEvent.count({
        where: { organizationId, eventType: 'ENTRY', occurredAt: { gte: todayStart } },
      }),
      this.prisma.accessEvent.count({
        where: { organizationId, eventType: 'DENIED', occurredAt: { gte: todayStart } },
      }),
      this.getSetupCounts(organizationId),
    ]);

    return {
      units,
      residents,
      gates,
      guards,
      activeInvitations,
      visitorsCurrentlyInside: currentlyInside.length,
      entriesToday,
      deniedEntriesToday,
      setup: {
        contactConfigured: Boolean(organization.contactEmail || organization.contactPhone),
        ...setup,
      },
    };
  }

  private async getSetupCounts(organizationId: string) {
    // The user's own resident membership must be active (correlated through `user`).
    const residentMembership = {
      memberships: {
        some: { organizationId, role: 'RESIDENT' as const, status: 'ACTIVE' as const },
      },
    };
    const activeResident = {
      organizationId,
      status: 'ACTIVE' as const,
      unit: { status: 'ACTIVE' as const },
    };
    const [activeGates, activeUnits, linked, activated, guardsAssigned, invitationsCreated] =
      await Promise.all([
        this.prisma.gate.count({ where: { organizationId, status: 'ACTIVE' } }),
        this.prisma.unit.count({ where: { organizationId, status: 'ACTIVE' } }),
        this.prisma.residentUnitMembership.findMany({
          where: { ...activeResident, user: residentMembership },
          distinct: ['userId'],
          select: { userId: true },
        }),
        this.prisma.residentUnitMembership.findMany({
          where: {
            ...activeResident,
            user: { ...residentMembership, passwordHash: { not: null }, status: 'ACTIVE' },
          },
          distinct: ['userId'],
          select: { userId: true },
        }),
        this.prisma.organizationMembership.count({
          where: {
            organizationId,
            role: 'SECURITY_GUARD',
            status: 'ACTIVE',
            user: { passwordHash: { not: null }, status: 'ACTIVE' },
            guardGateAssignments: { some: { status: 'ACTIVE', gate: { status: 'ACTIVE' } } },
          },
        }),
        this.prisma.invitation.count({ where: { organizationId } }),
      ]);
    return {
      activeGates,
      activeUnits,
      residentsLinked: linked.length,
      residentsActivated: activated.length,
      guardsAssigned,
      invitationsCreated,
    };
  }

  async getSettings(organizationId: string): Promise<OrganizationSettingsDto> {
    const organization = await this.prisma.organization.findUniqueOrThrow({
      where: { id: organizationId },
    });
    return this.toSettingsDto(organization);
  }

  /**
   * Changing `timezone` only changes how future local-time input
   * (invitation validFrom/validUntil entered by a resident) is converted
   * to UTC, and how already-stored UTC instants are DISPLAYED — it never
   * rewrites a single already-stored DateTime column. See
   * schema.prisma's Organization.timezone doc comment and
   * docs/database.md "Time handling."
   */
  async updateSettings(
    organizationId: string,
    body: UpdateOrganizationSettingsRequest,
    actor: ActorContext,
  ): Promise<OrganizationSettingsDto> {
    const before = await this.prisma.organization.findUniqueOrThrow({
      where: { id: organizationId },
    });

    const updated = await this.prisma.organization.update({
      where: { id: organizationId },
      data: body,
    });

    await this.audit.record({
      organizationId,
      actorType: 'USER',
      actorId: actor.userId,
      action: 'ORGANIZATION_SETTINGS_UPDATED',
      targetType: 'Organization',
      targetId: organizationId,
      metadata: this.diff(before, updated, [
        'name',
        'timezone',
        'contactEmail',
        'contactPhone',
        'logoUrl',
      ]),
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
    });

    return this.toSettingsDto(updated);
  }

  async getPolicy(organizationId: string): Promise<OrganizationPolicyDto> {
    return resolveOrganizationPolicy(this.prisma, organizationId);
  }

  /**
   * Upserts the OrganizationPolicy row (most organizations have none yet
   * — see schema.prisma's doc comment). Policy changes are NOT
   * retroactive: they only affect invitations/registrations/scans
   * created after the update. An already-issued AccessPass keeps
   * whatever validity/maxUses it was given at creation time regardless
   * of later policy edits — nothing in InvitationsService,
   * VisitorRegistrationService, or SecurityService re-reads policy for
   * an existing row. See docs/security.md "Policy change safety."
   */
  async updatePolicy(
    organizationId: string,
    body: UpdateOrganizationPolicyRequest,
    actor: ActorContext,
  ): Promise<OrganizationPolicyDto> {
    const before = await resolveOrganizationPolicy(this.prisma, organizationId);

    const updated = await this.prisma.organizationPolicy.upsert({
      where: { organizationId },
      create: { organizationId, ...DEFAULT_ORGANIZATION_POLICY, ...body },
      update: body,
    });

    await this.audit.record({
      organizationId,
      actorType: 'USER',
      actorId: actor.userId,
      action: 'ORGANIZATION_POLICY_UPDATED',
      targetType: 'OrganizationPolicy',
      targetId: organizationId,
      metadata: this.diff(before, updated, [
        'maxInvitationDurationHours',
        'maxFutureInvitationDays',
        'allowResidentVehiclePlate',
        'allowDayPass',
        'maxActiveInvitationsPerResident',
        'requireVisitorDocument',
        'requireVisitorDateOfBirth',
        'requireVisitorPhone',
        'requireGateIdentityCheck',
        'allowRecurringAccess',
        'maxRecurringDurationDays',
        'maxRecurringVisitsCap',
      ]),
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
    });

    return this.toPolicyDto(updated);
  }

  /**
   * Only the fields that actually changed, as {field: {before, after}} —
   * every field here is already non-sensitive display/policy metadata
   * (never a secret), so this can be stored directly as AuditEvent
   * metadata without redaction concerns beyond AuditService's own
   * defensive pass.
   */
  private diff<T extends object>(
    before: T,
    after: T,
    fields: (keyof T)[],
  ): Record<string, { before: unknown; after: unknown }> {
    const changed: Record<string, { before: unknown; after: unknown }> = {};
    const beforeRecord = before as Record<string, unknown>;
    const afterRecord = after as Record<string, unknown>;
    for (const field of fields) {
      const key = field as string;
      if (beforeRecord[key] !== afterRecord[key]) {
        changed[key] = { before: beforeRecord[key], after: afterRecord[key] };
      }
    }
    return changed;
  }

  private toSettingsDto(organization: {
    id: string;
    name: string;
    timezone: string;
    contactEmail: string | null;
    contactPhone: string | null;
    logoUrl: string | null;
  }): OrganizationSettingsDto {
    return {
      id: organization.id,
      name: organization.name,
      timezone: organization.timezone,
      contactEmail: organization.contactEmail,
      contactPhone: organization.contactPhone,
      logoUrl: organization.logoUrl,
    };
  }

  private toPolicyDto(policy: OrganizationPolicyDto): OrganizationPolicyDto {
    return {
      maxInvitationDurationHours: policy.maxInvitationDurationHours,
      maxFutureInvitationDays: policy.maxFutureInvitationDays,
      allowResidentVehiclePlate: policy.allowResidentVehiclePlate,
      allowDayPass: policy.allowDayPass,
      maxActiveInvitationsPerResident: policy.maxActiveInvitationsPerResident,
      requireVisitorDocument: policy.requireVisitorDocument,
      requireVisitorDateOfBirth: policy.requireVisitorDateOfBirth,
      requireVisitorPhone: policy.requireVisitorPhone,
      requireGateIdentityCheck: policy.requireGateIdentityCheck,
      allowRecurringAccess: policy.allowRecurringAccess,
      maxRecurringDurationDays: policy.maxRecurringDurationDays,
      maxRecurringVisitsCap: policy.maxRecurringVisitsCap,
    };
  }
}
