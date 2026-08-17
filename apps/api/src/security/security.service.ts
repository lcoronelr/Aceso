import { Injectable } from '@nestjs/common';
import { hashToken } from '@acceso/security';
import { Prisma } from '@acceso/database';
import type { ConfirmEntryRequest, ConfirmExitRequest } from '@acceso/validation';
import type {
  AccessDecisionReason,
  AccessEventSummaryDto,
  CurrentVisitorDto,
  EntryConfirmationResultDto,
  ExitConfirmationResultDto,
  IdentityCheckResult as IdentityCheckResultDto,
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
  };
}>;

interface RedemptionRow {
  id: string;
  status: string;
  useCount: number;
  maxUses: number | null;
}

@Injectable()
export class SecurityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly accessService: AccessService,
    private readonly guardGateAccess: GuardGateAccessResolver,
  ) {}

  /**
   * Lightweight "who's inside" view for the guard portal — same
   * underlying correct-at-any-scale query as the admin access log (see
   * AccessService.currentVisitors), but reached only through a proven
   * GuardGateAssignment, and returning only what a guard needs at the
   * gate (never the full admin access-log/audit capability). See Phase 7
   * spec section 16.
   */
  async currentVisitors(userId: string, gateId: string): Promise<CurrentVisitorDto[]> {
    const context = await this.guardGateAccess.resolve(userId, gateId);
    return this.accessService.currentVisitors(context.organizationId);
  }

  /**
   * Read-only. Never mutates the AccessPass — see docs/security.md
   * "Scan does not redeem." A guard may scan the same code any number of
   * times (accidentally, while checking ID, before the visitor reaches
   * the barrier) with zero effect on useCount.
   */
  async scan(userId: string, gateId: string, rawToken: string): Promise<ScanResultDto> {
    const context = await this.guardGateAccess.resolve(userId, gateId);
    const pass = await this.findPassByToken(rawToken);

    if (!pass) {
      return { decision: 'INVALID', identityCheckRequired: false };
    }
    if (pass.organizationId !== context.organizationId) {
      return { decision: 'WRONG_ORGANIZATION', identityCheckRequired: false };
    }

    const policy = await resolveOrganizationPolicy(this.prisma, context.organizationId);
    const outcome = computeAccessDecision(pass, pass.visitor);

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

    const existingEntry = await this.findIdempotentEvent(pass.id, 'ENTRY', body.idempotencyKey);
    if (existingEntry) {
      return this.buildEntryResult(pass, { decision: 'AUTHORIZED' }, existingEntry);
    }

    const policy = await resolveOrganizationPolicy(this.prisma, context.organizationId);
    const preCheck = computeAccessDecision(pass, pass.visitor);
    if (preCheck.decision === 'DENIED') {
      const event = await this.recordDenial(pass, context, preCheck.reason, 'NOT_REQUIRED', actor);
      return this.buildEntryResult(pass, preCheck, event);
    }

    // The guard's own explicit "no" overrides everything else — checked
    // before identity check so a guard can reject even when policy
    // doesn't require an identity check at all.
    if (body.reject) {
      const event = await this.recordDenial(pass, context, 'GUARD_DENIED', 'NOT_REQUIRED', actor);
      return this.buildEntryResult(pass, { decision: 'DENIED', reason: 'GUARD_DENIED' }, event);
    }

    let identityCheckResult: IdentityCheckResultDto = 'NOT_REQUIRED';
    if (policy.requireGateIdentityCheck) {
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
        );
        return this.buildEntryResult(pass, { decision: 'DENIED', reason }, event);
      }
    }

    const redemption = await this.prisma.$transaction(async (tx) => {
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
          return { redeemed: true as const, event: sibling };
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
        },
      });

      return { redeemed: true as const, event };
    });

    if (!redemption.redeemed) {
      // Re-fetch to report the real, current reason — the pre-check
      // passed, but the pass's own state moved (another guard's
      // concurrent redemption, or the validity window closed) between
      // the pre-check and the atomic UPDATE above.
      const fresh = await this.findPassByToken(body.token);
      const outcome = fresh ? computeAccessDecision(fresh, fresh.visitor) : preCheck;
      const reason = outcome.decision === 'DENIED' ? outcome.reason : 'OTHER';
      const event = await this.recordDenial(
        fresh ?? pass,
        context,
        reason,
        identityCheckResult,
        actor,
      );
      return this.buildEntryResult(fresh ?? pass, { decision: 'DENIED', reason }, event);
    }

    await this.audit.record({
      organizationId: context.organizationId,
      actorType: 'USER',
      actorId: userId,
      action: 'ENTRY_CONFIRMED',
      targetType: 'AccessEvent',
      targetId: redemption.event.id,
      metadata: {
        accessPassId: pass.id,
        visitorId: pass.visitorId,
        gateId: context.gateId,
        unitId: pass.unitId,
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

  /**
   * Does not touch AccessPass.useCount/status at all — a credential's
   * redemption state and a visitor's physical presence are different
   * concepts (see docs/security.md "Entry/exit state"). INSIDE/OUTSIDE
   * is derived from AccessEvent history, never a stored boolean.
   * Double-exit is idempotent (returns the prior exit); exiting without
   * ever having entered is rejected as NOT_INSIDE — see
   * docs/security.md "Exit rules" for why those two cases are handled
   * differently.
   */
  async confirmExit(
    userId: string,
    gateId: string,
    body: ConfirmExitRequest,
    actor: ActorContext,
  ): Promise<ExitConfirmationResultDto> {
    const context = await this.guardGateAccess.resolve(userId, gateId);
    const pass = await this.findPassByToken(body.token);

    if (!pass) {
      return { decision: 'INVALID' };
    }
    if (pass.organizationId !== context.organizationId) {
      return { decision: 'WRONG_ORGANIZATION' };
    }

    const existingExit = await this.findIdempotentEvent(pass.id, 'EXIT', body.idempotencyKey);
    if (existingExit) {
      return this.buildExitResult(pass, 'CONFIRMED', existingExit);
    }

    const lastMovement = await this.prisma.accessEvent.findFirst({
      where: { accessPassId: pass.id, eventType: { in: ['ENTRY', 'EXIT'] } },
      orderBy: { occurredAt: 'desc' },
    });

    if (!lastMovement || lastMovement.eventType !== 'ENTRY') {
      // Never entered, or already exited (double-exit without a fresh
      // idempotency key) — not the same visitor state as a genuine
      // idempotent retry, so this is a real rejection, not a
      // reconstructed success.
      return this.buildExitResult(pass, 'NOT_INSIDE');
    }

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
        eventType: 'EXIT',
        vehiclePlate: pass.vehiclePlate,
        idempotencyKey: body.idempotencyKey,
      },
    });

    await this.audit.record({
      organizationId: context.organizationId,
      actorType: 'USER',
      actorId: userId,
      action: 'EXIT_CONFIRMED',
      targetType: 'AccessEvent',
      targetId: event.id,
      metadata: {
        accessPassId: pass.id,
        visitorId: pass.visitorId,
        gateId: context.gateId,
        unitId: pass.unitId,
      },
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
    });

    await this.notifications.queueAndDispatch({
      organizationId: context.organizationId,
      recipientUserId: pass.invitation.createdByUserId,
      type: 'VISITOR_EXITED',
      payload: {
        visitorName: pass.visitor.fullName,
        gateName: context.gateName,
        occurredAt: event.occurredAt.toISOString(),
      },
    });

    return this.buildExitResult(pass, 'CONFIRMED', event);
  }

  private async findPassByToken(rawToken: string): Promise<PassWithRelations | null> {
    return this.prisma.accessPass.findUnique({
      where: { tokenHash: hashToken(rawToken) },
      include: {
        visitor: { include: { identities: true } },
        unit: true,
        invitation: true,
        organization: true,
      },
    });
  }

  private async findIdempotentEvent(
    accessPassId: string,
    eventType: 'ENTRY' | 'EXIT',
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

  private buildExitResult(
    pass: PassWithRelations,
    decision: 'CONFIRMED' | 'NOT_INSIDE',
    event?: { id: string; occurredAt: Date },
  ): ExitConfirmationResultDto {
    return {
      decision,
      organizationTimezone: pass.organization.timezone,
      visitor: this.toScanVisitor(pass),
      destination: { label: pass.unit.displayName },
      event: event ? { id: event.id, occurredAt: event.occurredAt.toISOString() } : undefined,
    };
  }
}
