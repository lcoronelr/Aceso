import { Injectable, Logger } from '@nestjs/common';
import { hashToken } from '@acceso/security';
import { Prisma } from '@acceso/database';
import type {
  ConfirmEntryRequest,
  ListAccessEventsQuery,
  ManualEntryRequest,
  PassLookupRequest,
} from '@acceso/validation';
import type {
  AccessDecisionReason,
  AccessEventDto,
  AccessEventSummaryDto,
  EntryConfirmationResultDto,
  GateUnitOptionDto,
  IdentityCheckResult as IdentityCheckResultDto,
  InvitationType as InvitationTypeDto,
  PaginatedDto,
  PassLookupCandidateDto,
  ScanPassDto,
  ScanResultDto,
  ScanVisitorDto,
} from '@acceso/types';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { AccessService } from '../access/access.service.js';
import { resolveOrganizationPolicy } from '../common/organization-policy.util.js';
import { computeAccessDecision } from './access-decision.util.js';
import { GuardGateAccessResolver, type GuardGateContext } from './guard-gate-access.util.js';
import { computeTodaysRecurringWindowUtc } from '../common/timezone.util.js';

interface ActorContext {
  ipAddress?: string | null;
  requestId?: string | null;
}

type PassWithRelations = Prisma.AccessPassGetPayload<{
  include: {
    visitor: { include: { identities: true } };
    unit: true;
    invitation: true;
    organization: true;
    recurrenceRule: true;
  };
}>;

interface RedemptionRow {
  id: string;
  status: string;
  useCount: number;
  maxUses: number | null;
}

const PASS_INCLUDE = {
  visitor: { include: { identities: true } },
  unit: true,
  invitation: true,
  organization: true,
  recurrenceRule: true,
} as const;

/** Stored on lookup-based AccessEvents and their audit records. */
type ManualEntryMetadata = {
  method: 'MANUAL_LOOKUP';
  reason: ManualEntryRequest['reason'];
  /** The resident whose invitation is the authorization basis. */
  authorizedByUserId: string;
};

@Injectable()
export class SecurityService {
  private readonly logger = new Logger('GateScan');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly accessService: AccessService,
    private readonly guardGateAccess: GuardGateAccessResolver,
  ) {}

  /**
   * Guard-facing entry log — same underlying query/pagination as the
   * admin access log (AccessService.list), but reached only through a
   * proven GuardGateAssignment and force-scoped to this gate and to
   * ENTRY events only: a guard portal that no longer scans exits has no
   * use for the admin log's DENIED/EXIT rows or other gates' events.
   * `query.gateId`/`query.eventType` are ignored even if a client sends
   * them — always overridden by the server-resolved gate.
   */
  async events(
    userId: string,
    gateId: string,
    query: ListAccessEventsQuery,
  ): Promise<PaginatedDto<AccessEventDto>> {
    const context = await this.guardGateAccess.resolve(userId, gateId);
    return this.accessService.list(context.organizationId, {
      ...query,
      gateId: context.gateId,
      eventType: 'ENTRY',
    });
  }

  /** Active homes of the gate's community, for the no-QR lookup form. */
  async gateUnits(userId: string, gateId: string): Promise<GateUnitOptionDto[]> {
    const context = await this.guardGateAccess.resolve(userId, gateId);
    const units = await this.prisma.unit.findMany({
      where: { organizationId: context.organizationId, status: 'ACTIVE' },
      select: { id: true, displayName: true },
      orderBy: { displayName: 'asc' },
    });
    return units.map((unit) => ({ unitId: unit.id, label: unit.displayName }));
  }

  /**
   * No-QR fallback, step 1: passes for one home whose visitor name contains
   * the typed text and that would be admitted right now. Both inputs are
   * required and results are capped, so this cannot enumerate visitors;
   * every search is audited (home and result count, not the typed name).
   */
  async lookupPasses(
    userId: string,
    gateId: string,
    body: PassLookupRequest,
    actor: ActorContext,
  ): Promise<PassLookupCandidateDto[]> {
    const context = await this.guardGateAccess.resolve(userId, gateId);
    const now = new Date();
    const passes = await this.prisma.accessPass.findMany({
      where: {
        organizationId: context.organizationId,
        unitId: body.unitId,
        status: 'ACTIVE',
        validFrom: { lte: now },
        validUntil: { gte: now },
        visitor: { fullName: { contains: body.visitorName, mode: 'insensitive' } },
      },
      include: PASS_INCLUDE,
      orderBy: { validFrom: 'desc' },
      take: 20,
    });
    const usable = passes
      .filter(
        (pass) =>
          computeAccessDecision(this.toDecisionInput(pass), pass.visitor).decision === 'AUTHORIZED',
      )
      .slice(0, 5);

    await this.audit.record({
      organizationId: context.organizationId,
      actorType: 'USER',
      actorId: context.userId,
      action: 'MANUAL_LOOKUP_SEARCHED',
      targetType: 'Unit',
      targetId: body.unitId,
      metadata: { gateId: context.gateId, results: usable.length },
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
    });

    return usable.map((pass) => {
      const identity = pass.visitor.identities[0];
      return {
        accessPassId: pass.id,
        visitorName: pass.visitor.fullName,
        unitLabel: pass.unit.displayName,
        passType: pass.invitation.type as InvitationTypeDto,
        validFrom: pass.validFrom.toISOString(),
        validUntil: pass.validUntil.toISOString(),
        organizationTimezone: pass.organization.timezone,
        document: identity
          ? { type: identity.documentType, last4: identity.documentNumberLast4 }
          : null,
      };
    });
  }

  /**
   * Read-only. Never mutates the AccessPass — see docs/security.md
   * "Scan does not redeem." A guard may scan the same code any number of
   * times (accidentally, while checking ID, before the visitor reaches
   * the barrier) with zero effect on useCount.
   */
  async scan(userId: string, gateId: string, rawToken: string): Promise<ScanResultDto> {
    const result = await this.evaluateScan(userId, gateId, rawToken);
    // Pilot measurement of failed scans (a scan writes nothing, by design):
    // one line per decision; never the token or the visitor.
    this.logger.log(
      `gate_scan decision=${result.decision}${result.reason ? ` reason=${result.reason}` : ''} gate=${gateId}`,
    );
    return result;
  }

  private async evaluateScan(
    userId: string,
    gateId: string,
    rawToken: string,
  ): Promise<ScanResultDto> {
    const context = await this.guardGateAccess.resolve(userId, gateId);
    const pass = await this.findPassByToken(rawToken);

    if (!pass) {
      return { decision: 'INVALID', identityCheckRequired: false };
    }
    if (pass.organizationId !== context.organizationId) {
      return { decision: 'WRONG_ORGANIZATION', identityCheckRequired: false };
    }

    const policy = await resolveOrganizationPolicy(this.prisma, context.organizationId);
    const outcome = computeAccessDecision(this.toDecisionInput(pass), pass.visitor);

    return {
      decision: outcome.decision,
      reason: outcome.decision === 'DENIED' ? outcome.reason : undefined,
      organizationTimezone: pass.organization.timezone,
      visitor: this.toScanVisitor(pass),
      destination: { label: pass.unit.displayName },
      pass: this.toScanPass(pass),
      vehiclePlate: pass.vehiclePlate,
      identityCheckRequired: outcome.decision === 'AUTHORIZED' && policy.requireGateIdentityCheck,
    };
  }

  /**
   * The atomic entry-confirmation transaction. Full revalidation from
   * scratch — never trusts a prior scan result. See
   * docs/security.md "Registration transaction & concurrency"-style
   * atomic-update-in-WHERE precedent, extended here to raw SQL because
   * Prisma's query builder cannot express the conditional
   * `SET status = CASE ... END` this needs (see the raw UPDATE below for
   * why). Idempotent: a retried request carrying the same
   * idempotencyKey for the same pass returns the original success
   * rather than re-evaluating against now-changed state — see
   * docs/security.md "Idempotency."
   */
  async confirmEntry(
    userId: string,
    gateId: string,
    body: ConfirmEntryRequest,
    actor: ActorContext,
  ): Promise<EntryConfirmationResultDto> {
    const context = await this.guardGateAccess.resolve(userId, gateId);
    const pass = await this.findPassByToken(body.token);

    if (!pass) {
      return { decision: 'INVALID' };
    }
    if (pass.organizationId !== context.organizationId) {
      return { decision: 'WRONG_ORGANIZATION' };
    }
    return this.redeemEntry(pass, context, body, actor, null);
  }

  /**
   * No-QR fallback (docs/security.md "Gate exception: pass lookup"): the
   * same revalidation and atomic redemption as confirmEntry, for a pass the
   * guard found by home + visitor name. Authorization still comes only from
   * the pass the resident issued; because the QR was not presented, the
   * identity check is required whatever the community's policy. The event
   * is an ordinary ENTRY marked MANUAL_LOOKUP with the reason and the
   * authorizing resident, so it is distinguishable in the access log.
   */
  async confirmManualEntry(
    userId: string,
    gateId: string,
    body: ManualEntryRequest,
    actor: ActorContext,
  ): Promise<EntryConfirmationResultDto> {
    const context = await this.guardGateAccess.resolve(userId, gateId);
    const pass = await this.prisma.accessPass.findFirst({
      where: { id: body.accessPassId, organizationId: context.organizationId },
      include: PASS_INCLUDE,
    });
    if (!pass) {
      return { decision: 'INVALID' };
    }
    return this.redeemEntry(
      pass,
      context,
      { identityCheck: body.identityCheck, idempotencyKey: body.idempotencyKey },
      actor,
      {
        method: 'MANUAL_LOOKUP',
        reason: body.reason,
        authorizedByUserId: pass.invitation.createdByUserId,
      },
    );
  }

  private async redeemEntry(
    pass: PassWithRelations,
    context: GuardGateContext,
    body: Pick<ConfirmEntryRequest, 'identityCheck' | 'reject' | 'idempotencyKey'>,
    actor: ActorContext,
    manual: ManualEntryMetadata | null,
  ): Promise<EntryConfirmationResultDto> {
    const userId = context.userId;
    const existingEntry = await this.findIdempotentEvent(pass.id, 'ENTRY', body.idempotencyKey);
    if (existingEntry) {
      return this.buildEntryResult(pass, { decision: 'AUTHORIZED' }, existingEntry);
    }

    const policy = await resolveOrganizationPolicy(this.prisma, context.organizationId);
    const preCheck = computeAccessDecision(this.toDecisionInput(pass), pass.visitor);
    if (preCheck.decision === 'DENIED') {
      const event = await this.recordDenial(
        pass,
        context,
        preCheck.reason,
        'NOT_REQUIRED',
        actor,
        manual,
      );
      return this.buildEntryResult(pass, preCheck, event);
    }

    // The guard's own explicit "no" overrides everything else — checked
    // before identity check so a guard can reject even when policy
    // doesn't require an identity check at all.
    if (body.reject) {
      const event = await this.recordDenial(
        pass,
        context,
        'GUARD_DENIED',
        'NOT_REQUIRED',
        actor,
        manual,
      );
      return this.buildEntryResult(pass, { decision: 'DENIED', reason: 'GUARD_DENIED' }, event);
    }

    let identityCheckResult: IdentityCheckResultDto = 'NOT_REQUIRED';
    if (policy.requireGateIdentityCheck || manual) {
      if (body.identityCheck === 'MATCHED') {
        identityCheckResult = 'MATCHED';
      } else {
        const reason: AccessDecisionReason =
          body.identityCheck === 'MISMATCH' ? 'IDENTITY_MISMATCH' : 'IDENTITY_NOT_PRESENTED';
        const event = await this.recordDenial(
          pass,
          context,
          reason,
          body.identityCheck ?? 'NOT_PRESENTED',
          actor,
          manual,
        );
        return this.buildEntryResult(pass, { decision: 'DENIED', reason }, event);
      }
    }

    // Computed fresh right before the transaction (and again on every
    // retried attempt) from "now" — see computeTodaysRecurringWindowUtc's
    // doc comment for why this is a UX-correctness computation, not a
    // security one, unlike the double-redemption race the rest of this
    // query protects against. `null` (no rule, or today isn't a
    // scheduled day) becomes a window that can never match, which
    // combined with the `recurrenceRuleId IS NULL` escape hatch below
    // correctly denies a RECURRING pass outside its schedule while never
    // affecting a non-recurring pass.
    const recurringWindow = pass.recurrenceRule
      ? computeTodaysRecurringWindowUtc(pass.recurrenceRule, pass.organization.timezone)
      : null;
    const recurringWindowStart = recurringWindow?.windowStart ?? new Date(0);
    const recurringWindowEnd = recurringWindow?.windowEnd ?? new Date(0);

    const transaction = this.prisma.$transaction(async (tx) => {
      // now() is evaluated server-side by Postgres in the session's
      // configured TimeZone (e.g. America/Managua locally, per
      // docs/security.md "Time handling"), but validFrom/validUntil are
      // stored as UTC-equivalent naive timestamp(3) values (Prisma's own
      // convention). Comparing them against bare `now()` would implicitly
      // convert through the session zone and skew the comparison by the
      // zone's UTC offset — `now() AT TIME ZONE 'UTC'` forces the
      // comparison onto the same UTC-naive footing the columns are
      // already stored in.
      const rows = await tx.$queryRaw<RedemptionRow[]>(Prisma.sql`
        UPDATE access_passes
        SET "useCount" = "useCount" + 1,
            "status" = CASE
              WHEN "maxUses" IS NOT NULL AND "useCount" + 1 >= "maxUses" THEN 'USED'::"AccessPassStatus"
              ELSE "status"
            END,
            "updatedAt" = (now() AT TIME ZONE 'UTC')
        WHERE "id" = ${pass.id}
          AND "organizationId" = ${context.organizationId}
          AND "status" = 'ACTIVE'
          AND "validFrom" <= (now() AT TIME ZONE 'UTC')
          AND "validUntil" >= (now() AT TIME ZONE 'UTC')
          AND ("maxUses" IS NULL OR "useCount" < "maxUses")
          AND (
            "recurrenceRuleId" IS NULL
            -- Unlike validFrom/validUntil above, these two bind
            -- parameters are real Date instances (absolute instants,
            -- not naive wall-clock values) — comparing them against
            -- now() (timestamptz) directly, both cast explicitly to
            -- timestamptz, keeps this comparison unambiguous
            -- regardless of the session's configured TimeZone. See
            -- computeTodaysRecurringWindowUtc's doc comment.
            OR now() BETWEEN ${recurringWindowStart}::timestamptz AND ${recurringWindowEnd}::timestamptz
          )
        RETURNING "id", "status", "useCount", "maxUses"
      `);

      if (rows.length === 0) {
        // Lost the race (or the state genuinely changed since preCheck).
        // Before concluding "denied," check whether this exact
        // idempotency key already won under us — see the class doc
        // comment: a concurrent retry of the SAME action must observe
        // its own twin's success, not a spurious USED/EXPIRED denial.
        // Postgres's row lock on the UPDATE above guarantees any sibling
        // transaction that touched this row already committed before
        // this SELECT runs, so it's visible under READ COMMITTED.
        const sibling = await this.findIdempotentEvent(pass.id, 'ENTRY', body.idempotencyKey, tx);
        if (sibling) {
          // The twin request recorded it and also audits/notifies.
          return { redeemed: true as const, event: sibling, created: false };
        }
        return { redeemed: false as const };
      }

      const event = await tx.accessEvent.create({
        data: {
          organizationId: context.organizationId,
          visitorId: pass.visitorId,
          accessPassId: pass.id,
          invitationId: pass.invitationId,
          unitId: pass.unitId,
          gateId: context.gateId,
          guardUserId: context.userId,
          guardMembershipId: context.membershipId,
          eventType: 'ENTRY',
          identityCheckResult,
          vehiclePlate: pass.vehiclePlate,
          idempotencyKey: body.idempotencyKey,
          ...(manual && { metadata: manual }),
        },
      });

      return { redeemed: true as const, event, created: true };
    });
    // For a pass without a use limit (DAY_PASS, recurring) the UPDATE above
    // cannot lose, so two simultaneous submissions of the same action both
    // reach the INSERT and the unique idempotency index aborts one
    // transaction. That is the same retry as the sibling case above: report
    // the event the twin committed instead of a 500.
    const redemption = await transaction.catch(async (error: unknown) => {
      if (typeof error === 'object' && error && 'code' in error && error.code === 'P2002') {
        const sibling = await this.findIdempotentEvent(pass.id, 'ENTRY', body.idempotencyKey);
        if (sibling) return { redeemed: true as const, event: sibling, created: false };
      }
      throw error;
    });

    if (!redemption.redeemed) {
      // Re-fetch to report the real, current reason — the pre-check
      // passed, but the pass's own state moved (another guard's
      // concurrent redemption, or the validity window closed) between
      // the pre-check and the atomic UPDATE above.
      const fresh = await this.prisma.accessPass.findUnique({
        where: { id: pass.id },
        include: PASS_INCLUDE,
      });
      const outcome = fresh
        ? computeAccessDecision(this.toDecisionInput(fresh), fresh.visitor)
        : preCheck;
      const reason = outcome.decision === 'DENIED' ? outcome.reason : 'OTHER';
      const event = await this.recordDenial(
        fresh ?? pass,
        context,
        reason,
        identityCheckResult,
        actor,
        manual,
      );
      return this.buildEntryResult(fresh ?? pass, { decision: 'DENIED', reason }, event);
    }

    if (!redemption.created) {
      return this.buildEntryResult(pass, { decision: 'AUTHORIZED' }, redemption.event);
    }

    await this.audit.record({
      organizationId: context.organizationId,
      actorType: 'USER',
      actorId: userId,
      action: manual ? 'MANUAL_LOOKUP_ENTRY_CONFIRMED' : 'ENTRY_CONFIRMED',
      targetType: 'AccessEvent',
      targetId: redemption.event.id,
      metadata: {
        accessPassId: pass.id,
        visitorId: pass.visitorId,
        gateId: context.gateId,
        unitId: pass.unitId,
        ...manual,
      },
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
    });

    await this.notifications.queueAndDispatch({
      organizationId: context.organizationId,
      recipientUserId: pass.invitation.createdByUserId,
      type: 'VISITOR_ENTERED',
      payload: {
        visitorName: pass.visitor.fullName,
        gateName: context.gateName,
        occurredAt: redemption.event.occurredAt.toISOString(),
      },
    });

    return this.buildEntryResult(pass, { decision: 'AUTHORIZED' }, redemption.event);
  }

  private async findPassByToken(rawToken: string): Promise<PassWithRelations | null> {
    return this.prisma.accessPass.findUnique({
      where: { tokenHash: hashToken(rawToken) },
      include: PASS_INCLUDE,
    });
  }

  /** Flattens the two fields computeAccessDecision needs for its recurring-window check onto the pass shape it expects. */
  private toDecisionInput(pass: PassWithRelations): Parameters<typeof computeAccessDecision>[0] {
    return { ...pass, organizationTimezone: pass.organization.timezone };
  }

  private async findIdempotentEvent(
    accessPassId: string,
    eventType: 'ENTRY',
    idempotencyKey: string,
    client: PrismaService | Prisma.TransactionClient = this.prisma,
  ) {
    return client.accessEvent.findUnique({
      where: { accessPassId_eventType_idempotencyKey: { accessPassId, eventType, idempotencyKey } },
    });
  }

  private async recordDenial(
    pass: PassWithRelations,
    context: GuardGateContext,
    reason: AccessDecisionReason,
    identityCheckResult: IdentityCheckResultDto,
    actor: ActorContext,
    manual: ManualEntryMetadata | null = null,
  ) {
    const event = await this.prisma.accessEvent.create({
      data: {
        organizationId: context.organizationId,
        visitorId: pass.visitorId,
        accessPassId: pass.id,
        invitationId: pass.invitationId,
        unitId: pass.unitId,
        gateId: context.gateId,
        guardUserId: context.userId,
        guardMembershipId: context.membershipId,
        eventType: 'DENIED',
        decisionReason: reason,
        identityCheckResult,
        vehiclePlate: pass.vehiclePlate,
        ...(manual && { metadata: manual }),
      },
    });

    await this.audit.record({
      organizationId: context.organizationId,
      actorType: 'USER',
      actorId: context.userId,
      action: 'ENTRY_DENIED',
      targetType: 'AccessEvent',
      targetId: event.id,
      metadata: {
        accessPassId: pass.id,
        visitorId: pass.visitorId,
        gateId: context.gateId,
        unitId: pass.unitId,
        reason,
        ...manual,
      },
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
    });

    return event;
  }

  private toScanVisitor(pass: PassWithRelations): ScanVisitorDto {
    const identity = pass.visitor.identities[0];
    return {
      name: pass.visitor.fullName,
      document: identity
        ? {
            type: identity.documentType,
            last4: identity.documentNumberLast4,
            verificationStatus: identity.verificationStatus,
          }
        : null,
    };
  }

  private toScanPass(pass: PassWithRelations): ScanPassDto {
    return {
      type: pass.invitation.type as ScanPassDto['type'],
      validFrom: pass.validFrom.toISOString(),
      validUntil: pass.validUntil.toISOString(),
      remainingUses: pass.maxUses === null ? null : Math.max(0, pass.maxUses - pass.useCount),
      recurrence: pass.recurrenceRule
        ? {
            daysOfWeek: pass.recurrenceRule.daysOfWeek,
            startTime: pass.recurrenceRule.startTime,
            endTime: pass.recurrenceRule.endTime,
            maxVisits: pass.recurrenceRule.maxVisits,
          }
        : null,
    };
  }

  private buildEntryResult(
    pass: PassWithRelations,
    outcome: { decision: 'AUTHORIZED' } | { decision: 'DENIED'; reason: AccessDecisionReason },
    event: { id: string; occurredAt: Date },
  ): EntryConfirmationResultDto {
    const summary: AccessEventSummaryDto = {
      id: event.id,
      occurredAt: event.occurredAt.toISOString(),
    };
    return {
      decision: outcome.decision,
      reason: outcome.decision === 'DENIED' ? outcome.reason : undefined,
      organizationTimezone: pass.organization.timezone,
      visitor: this.toScanVisitor(pass),
      destination: { label: pass.unit.displayName },
      pass: this.toScanPass(pass),
      event: summary,
    };
  }
}
