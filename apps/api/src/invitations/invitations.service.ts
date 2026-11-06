import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { generateSecureToken, hashToken } from '@acceso/security';
import type { Env } from '@acceso/config';
import type { Prisma } from '@acceso/database';
import type {
  CreateInvitationRequest,
  ListInvitationsQuery,
  RevokeInvitationRequest,
} from '@acceso/validation';
import type {
  CreateInvitationResponseDto,
  InvitationDto,
  InvitationType as InvitationTypeDto,
  PaginatedDto,
  TokenResolveResponseDto,
} from '@acceso/types';
import { ENV } from '../config/env.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import {
  ForbiddenTenantException,
  InvitationPolicyViolationException,
} from '../common/exceptions/app-exception.js';
import { buildPaginationMeta, paginationSkip } from '../common/pagination.util.js';
import {
  resolveOrganizationPolicy,
  type ResolvedOrganizationPolicy,
} from '../common/organization-policy.util.js';
import { computeEffectiveStatus, computeTokenResolutionState } from './invitation-status.util.js';
import { toAccessPassSummary } from '../access-passes/access-pass-status.util.js';

interface ActorContext {
  userId: string;
  ipAddress?: string | null;
  requestId?: string | null;
}

type InvitationWithUnit = Prisma.InvitationGetPayload<{
  include: {
    unit: true;
    organization: true;
    accessPass: { include: { accessEvents: true } };
    recurrenceRule: true;
  };
}>;

/** Small grace window for clock skew between client and server. */
const VALID_FROM_PAST_GRACE_MS = 5 * 60 * 1000;

@Injectable()
export class InvitationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async list(userId: string, query: ListInvitationsQuery): Promise<PaginatedDto<InvitationDto>> {
    const now = new Date();
    const where: Prisma.InvitationWhereInput = {
      createdByUserId: userId,
      organization: { memberships: { some: { userId, role: 'RESIDENT', status: 'ACTIVE' } } },
    };

    switch (query.status) {
      case 'REVOKED':
        where.status = 'REVOKED';
        break;
      case 'REGISTERED':
        where.status = 'REGISTERED';
        break;
      case 'EXPIRED':
        where.status = 'PENDING_REGISTRATION';
        where.validUntil = { lt: now };
        break;
      case 'NOT_ACTIVE_YET':
        where.status = 'PENDING_REGISTRATION';
        where.validFrom = { gt: now };
        break;
      case 'PENDING_REGISTRATION':
        where.status = 'PENDING_REGISTRATION';
        where.validFrom = { lte: now };
        where.validUntil = { gte: now };
        break;
      default:
        break;
    }

    const [rows, total] = await Promise.all([
      this.prisma.invitation.findMany({
        where,
        include: {
          unit: true,
          organization: true,
          accessPass: { include: { accessEvents: true } },
          recurrenceRule: true,
        },
        // Most-recent-first: a resident cares about their newest
        // invitations, unlike the admin unit/gate lists which sort by
        // name since those are small, browsed-alphabetically catalogs.
        orderBy: { createdAt: 'desc' },
        skip: paginationSkip(query.page, query.limit),
        take: query.limit,
      }),
      this.prisma.invitation.count({ where }),
    ]);

    return {
      data: rows.map((row) => this.toDto(row, now)),
      pagination: buildPaginationMeta(query.page, query.limit, total),
    };
  }

  async create(
    userId: string,
    body: CreateInvitationRequest,
    actor: ActorContext,
  ): Promise<CreateInvitationResponseDto> {
    const { unit, organizationId } = await this.assertResidentOwnsUnit(userId, body.unitId);
    const policy = await resolveOrganizationPolicy(this.prisma, organizationId);

    const now = new Date();
    const validFrom = new Date(body.validFrom);
    const validUntil = new Date(body.validUntil);

    this.validateAgainstPolicy({
      validFrom,
      validUntil,
      type: body.type,
      vehiclePlate: body.vehiclePlate,
      recurrence: body.recurrence,
      policy,
      now,
    });

    const activeCount = await this.prisma.invitation.count({
      where: {
        createdByUserId: userId,
        status: 'PENDING_REGISTRATION',
        validUntil: { gt: now },
      },
    });
    if (activeCount >= policy.maxActiveInvitationsPerResident) {
      throw new InvitationPolicyViolationException(
        `You already have ${policy.maxActiveInvitationsPerResident} active invitations. ` +
          'Revoke one before creating another.',
      );
    }

    const rawToken = generateSecureToken();
    // SINGLE_USE is exactly one entry by definition; DAY_PASS is
    // unlimited entries within its validity window (no scanning/
    // consumption logic exists yet — Phase 5/6 — so this is purely
    // descriptive for now, not enforced anywhere in Phase 4).
    const maxUses = body.type === 'SINGLE_USE' ? 1 : null;

    const invitation = await this.prisma.$transaction(async (tx) => {
      // InvitationUncheckedCreateInput (the variant TS infers here, since
      // every other relation on this call is already a scalar FK) only
      // exposes recurrenceRuleId, not a nested `recurrenceRule: {create}`
      // — so the RecurrenceRule row has to be created first and linked by
      // id, both inside the same transaction so neither is ever left
      // orphaned by the other failing.
      const recurrenceRule = body.recurrence
        ? await tx.recurrenceRule.create({
            data: {
              organizationId,
              daysOfWeek: body.recurrence.daysOfWeek,
              startTime: body.recurrence.startTime,
              endTime: body.recurrence.endTime,
              maxVisits: body.recurrence.maxVisits ?? null,
            },
          })
        : null;

      return tx.invitation.create({
        data: {
          organizationId,
          unitId: unit.id,
          createdByUserId: userId,
          visitorName: body.visitorName,
          visitorPhone: body.visitorPhone ?? null,
          vehiclePlate: body.vehiclePlate ?? null,
          type: body.type,
          validFrom,
          validUntil,
          maxUses,
          registrationTokenHash: hashToken(rawToken),
          // V1 types have no reason for the registration link to outlive
          // the visit window itself — kept as a distinct column (not just
          // reusing validUntil) so a later type (e.g. RECURRING) can give
          // it an independent lifetime without a schema change.
          registrationTokenExpiresAt: validUntil,
          recurrenceRuleId: recurrenceRule?.id ?? null,
        },
        include: {
          unit: true,
          organization: true,
          accessPass: { include: { accessEvents: true } },
          recurrenceRule: true,
        },
      });
    });

    await this.audit.record({
      organizationId,
      actorType: 'USER',
      actorId: userId,
      action: 'INVITATION_CREATED',
      targetType: 'Invitation',
      targetId: invitation.id,
      metadata: {
        unitId: unit.id,
        type: body.type,
        validFrom: validFrom.toISOString(),
        validUntil: validUntil.toISOString(),
      },
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
    });

    return {
      invitation: this.toDto(invitation, now),
      shareUrl: `${this.env.APP_URL}/i/${rawToken}`,
    };
  }

  async getDetail(userId: string, invitationId: string): Promise<InvitationDto> {
    const invitation = await this.prisma.invitation.findFirst({
      where: {
        id: invitationId,
        createdByUserId: userId,
        organization: { memberships: { some: { userId, role: 'RESIDENT', status: 'ACTIVE' } } },
      },
      include: {
        unit: true,
        organization: true,
        accessPass: { include: { accessEvents: true } },
        recurrenceRule: true,
      },
    });
    if (!invitation) {
      throw new NotFoundException('Invitation not found.');
    }
    return this.toDto(invitation);
  }

  /**
   * Revoking an already-REVOKED invitation is treated as idempotent
   * success (no error, no duplicate audit event, original revokedAt/
   * reason preserved) — a resident double-tapping "revoke" (slow network,
   * accidental resubmit) shouldn't see an error for an action whose
   * intent is already satisfied. Revoking a REGISTERED invitation is
   * rejected: Phase 5 treats that as terminal from the invitation's
   * perspective (the resulting access pass, not the invitation, is what
   * would need revoking).
   */
  async revoke(
    userId: string,
    invitationId: string,
    body: RevokeInvitationRequest,
    actor: ActorContext,
  ): Promise<InvitationDto> {
    const invitation = await this.prisma.invitation.findFirst({
      where: {
        id: invitationId,
        createdByUserId: userId,
        organization: { memberships: { some: { userId, role: 'RESIDENT', status: 'ACTIVE' } } },
      },
      include: {
        unit: true,
        organization: true,
        accessPass: { include: { accessEvents: true } },
        recurrenceRule: true,
      },
    });
    if (!invitation) {
      throw new NotFoundException('Invitation not found.');
    }

    if (invitation.status === 'REVOKED') {
      return this.toDto(invitation);
    }
    if (invitation.status === 'REGISTERED') {
      throw new ConflictException(
        'This invitation has already been registered and can no longer be revoked.',
      );
    }

    const result = await this.prisma.invitation.updateMany({
      where: {
        id: invitationId,
        createdByUserId: userId,
        status: 'PENDING_REGISTRATION',
        organization: { memberships: { some: { userId, role: 'RESIDENT', status: 'ACTIVE' } } },
      },
      data: {
        status: 'REVOKED',
        revokedAt: new Date(),
        revokedByUserId: userId,
        revocationReason: body.reason ?? null,
      },
    });

    if (result.count > 0) {
      await this.audit.record({
        organizationId: invitation.organizationId,
        actorType: 'USER',
        actorId: userId,
        action: 'INVITATION_REVOKED',
        targetType: 'Invitation',
        targetId: invitation.id,
        metadata: { unitId: invitation.unitId, reason: body.reason },
        ipAddress: actor.ipAddress,
        requestId: actor.requestId,
      });
    }

    return this.getDetail(userId, invitationId);
  }

  /**
   * Public, unauthenticated token resolution. Always returns 200 with a
   * `state` field rather than varying HTTP status by outcome — a 404 vs
   * 200 split is itself an enumeration oracle. A token that doesn't
   * exist, is malformed, or belongs to a different tenant all collapse
   * into INVALID; EXPIRED/REVOKED are only distinguishable by someone who
   * already possesses the real token (not guessable), so surfacing them
   * honestly is not an enumeration risk. See docs/security.md.
   */
  async resolveToken(rawToken: string): Promise<TokenResolveResponseDto> {
    const invitation = await this.prisma.invitation.findUnique({
      where: { registrationTokenHash: hashToken(rawToken) },
      // No accessPass here — this public endpoint intentionally never
      // exposes pass data, even indirectly; see docs/security.md
      // "Pass-view credential."
      include: { unit: true, organization: true, recurrenceRule: true },
    });

    if (!invitation) {
      return { state: 'INVALID' };
    }

    const state = computeTokenResolutionState(invitation, invitation.registrationTokenExpiresAt);

    let registration: TokenResolveResponseDto['registration'];
    if (state === 'VALID' || state === 'NOT_ACTIVE_YET') {
      const policy = await resolveOrganizationPolicy(this.prisma, invitation.organizationId);
      registration = {
        requireVisitorDocument: policy.requireVisitorDocument,
        requireVisitorDateOfBirth: policy.requireVisitorDateOfBirth,
        requireVisitorPhone: policy.requireVisitorPhone,
        allowVehiclePlate: policy.allowResidentVehiclePlate,
      };
    }

    return {
      state,
      organizationName: invitation.organization.name,
      organizationTimezone: invitation.organization.timezone,
      // The community is the data controller (Ley 787 Art. 7 b): the
      // privacy notice must say how to reach it to exercise data rights.
      organizationContactEmail: invitation.organization.contactEmail,
      organizationContactPhone: invitation.organization.contactPhone,
      unitLabel: invitation.unit.displayName,
      type: invitation.type as InvitationTypeDto,
      validFrom: invitation.validFrom.toISOString(),
      validUntil: invitation.validUntil.toISOString(),
      visitorName: invitation.visitorName,
      vehiclePlate: invitation.vehiclePlate,
      // Prefills the form only when the community requires a phone, so the
      // link reveals no more of what the resident typed than it must.
      ...(registration?.requireVisitorPhone && { visitorPhone: invitation.visitorPhone }),
      recurrence: invitation.recurrenceRule
        ? {
            daysOfWeek: invitation.recurrenceRule.daysOfWeek,
            startTime: invitation.recurrenceRule.startTime,
            endTime: invitation.recurrenceRule.endTime,
            maxVisits: invitation.recurrenceRule.maxVisits,
          }
        : null,
      registration,
    };
  }

  /**
   * Proves resident ownership in a single query rather than fetching the
   * unit by bare id first — a null result here means "not found, not
   * yours, or not active," collapsed on purpose (see docs/security.md
   * "Database safety").
   */
  private async assertResidentOwnsUnit(
    userId: string,
    unitId: string,
  ): Promise<{ unit: { id: string; code: string; displayName: string }; organizationId: string }> {
    const link = await this.prisma.residentUnitMembership.findFirst({
      where: { userId, unitId, status: 'ACTIVE', unit: { status: 'ACTIVE' } },
      include: { unit: true },
    });
    if (!link) {
      throw new ForbiddenTenantException('You are not an active resident of this unit.');
    }

    const membership = await this.prisma.organizationMembership.findFirst({
      where: { userId, organizationId: link.organizationId, role: 'RESIDENT', status: 'ACTIVE' },
    });
    if (!membership) {
      throw new ForbiddenTenantException(
        'Your resident membership in this organization is not active.',
      );
    }

    return { unit: link.unit, organizationId: link.organizationId };
  }

  private validateAgainstPolicy(params: {
    validFrom: Date;
    validUntil: Date;
    type: string;
    vehiclePlate?: string;
    recurrence?: { maxVisits?: number };
    policy: ResolvedOrganizationPolicy;
    now: Date;
  }): void {
    const { validFrom, validUntil, type, vehiclePlate, recurrence, policy, now } = params;

    if (validFrom.getTime() < now.getTime() - VALID_FROM_PAST_GRACE_MS) {
      throw new InvitationPolicyViolationException('validFrom cannot be in the past.');
    }

    const maxFutureMs = policy.maxFutureInvitationDays * 24 * 60 * 60 * 1000;
    if (validFrom.getTime() - now.getTime() > maxFutureMs) {
      throw new InvitationPolicyViolationException(
        `Invitations cannot be scheduled more than ${policy.maxFutureInvitationDays} days in advance.`,
      );
    }

    const durationMs = validUntil.getTime() - validFrom.getTime();
    // RECURRING's validFrom/validUntil is the outer date range (e.g.
    // "Sep 1 to Dec 31"), a fundamentally different quantity than a
    // SINGLE_USE/DAY_PASS's single-visit window — bounded against its
    // own policy field rather than maxInvitationDurationHours, which
    // stays meaningless for this type.
    if (type === 'RECURRING') {
      const maxDurationMs = policy.maxRecurringDurationDays * 24 * 60 * 60 * 1000;
      if (durationMs > maxDurationMs) {
        throw new InvitationPolicyViolationException(
          `Recurring invitations cannot span more than ${policy.maxRecurringDurationDays} days.`,
        );
      }
    } else {
      const maxDurationMs = policy.maxInvitationDurationHours * 60 * 60 * 1000;
      if (durationMs > maxDurationMs) {
        throw new InvitationPolicyViolationException(
          `Invitations cannot be valid for more than ${policy.maxInvitationDurationHours} hours.`,
        );
      }
    }

    if (type === 'DAY_PASS' && !policy.allowDayPass) {
      throw new InvitationPolicyViolationException(
        'Day-pass invitations are not allowed for this organization.',
      );
    }

    if (type === 'RECURRING') {
      if (!policy.allowRecurringAccess) {
        throw new InvitationPolicyViolationException(
          'Recurring invitations are not allowed for this organization.',
        );
      }
      if (recurrence?.maxVisits && recurrence.maxVisits > policy.maxRecurringVisitsCap) {
        throw new InvitationPolicyViolationException(
          `maxVisits cannot exceed ${policy.maxRecurringVisitsCap} for this organization.`,
        );
      }
    }

    if (vehiclePlate && !policy.allowResidentVehiclePlate) {
      throw new InvitationPolicyViolationException(
        'Vehicle plates are not allowed for this organization.',
      );
    }
  }

  private toDto(invitation: InvitationWithUnit, now: Date = new Date()): InvitationDto {
    return {
      id: invitation.id,
      unitId: invitation.unitId,
      unitCode: invitation.unit.code,
      unitDisplayName: invitation.unit.displayName,
      organizationTimezone: invitation.organization.timezone,
      visitorName: invitation.visitorName,
      visitorPhone: invitation.visitorPhone,
      vehiclePlate: invitation.vehiclePlate,
      type: invitation.type as InvitationTypeDto,
      status: computeEffectiveStatus(invitation, now),
      validFrom: invitation.validFrom.toISOString(),
      validUntil: invitation.validUntil.toISOString(),
      maxUses: invitation.maxUses,
      revokedAt: invitation.revokedAt?.toISOString() ?? null,
      revocationReason: invitation.revocationReason,
      createdAt: invitation.createdAt.toISOString(),
      recurrence: invitation.recurrenceRule
        ? {
            daysOfWeek: invitation.recurrenceRule.daysOfWeek,
            startTime: invitation.recurrenceRule.startTime,
            endTime: invitation.recurrenceRule.endTime,
            maxVisits: invitation.recurrenceRule.maxVisits,
          }
        : null,
      accessPass: invitation.accessPass
        ? toAccessPassSummary(invitation.accessPass, invitation.accessPass.accessEvents, now)
        : null,
    };
  }
}
