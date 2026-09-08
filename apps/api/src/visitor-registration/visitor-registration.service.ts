import { ConflictException, Inject, Injectable, Logger } from '@nestjs/common';
import { generateSecureToken, hashIdentityLookup, hashToken } from '@acceso/security';
import type { Env } from '@acceso/config';
import type { Prisma } from '@acceso/database';
import type { RegisterVisitorRequest } from '@acceso/validation';
import type {
  RegisterVisitorResponseDto,
  InvitationType as InvitationTypeDto,
} from '@acceso/types';
import { ENV } from '../config/env.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { VehiclesService } from '../vehicles/vehicles.service.js';
import {
  RegistrationPolicyViolationException,
  RegistrationTokenInvalidException,
} from '../common/exceptions/app-exception.js';
import { resolveOrganizationPolicy } from '../common/organization-policy.util.js';
import { computeEffectivePassStatus } from '../access-passes/access-pass-status.util.js';

interface ActorContext {
  ipAddress?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
}

/** Consent copy hasn't shipped yet — bump this identifier whenever real, legally-reviewed text lands. See docs/security.md "Privacy." */
const CONSENT_POLICY_VERSION = 'phase5-placeholder-v1';

@Injectable()
export class VisitorRegistrationService {
  private readonly logger = new Logger('VisitorRegistration');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly vehicles: VehiclesService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /**
   * Public, token-authenticated visitor registration. Independently
   * revalidates the invitation in full — never trusts a prior GET
   * /resolve response — then performs the invitation's
   * PENDING_REGISTRATION -> REGISTERED transition followed by
   * visitor/consent/access-pass creation, inside a single transaction.
   * See docs/security.md "Registration transaction & concurrency" for
   * why the atomic `updateMany` has to run FIRST (not an explicit row
   * lock, and not last) — it's what actually guarantees exactly one
   * AccessPass per invitation under concurrent submissions.
   */
  async register(
    rawInvitationToken: string,
    body: RegisterVisitorRequest,
    actor: ActorContext,
  ): Promise<RegisterVisitorResponseDto> {
    const now = new Date();

    const invitation = await this.prisma.invitation.findUnique({
      where: { registrationTokenHash: hashToken(rawInvitationToken) },
      include: { unit: true, organization: true, recurrenceRule: true },
    });
    if (!invitation) {
      throw new RegistrationTokenInvalidException();
    }
    this.assertRegistrable(invitation, now);

    const policy = await resolveOrganizationPolicy(this.prisma, invitation.organizationId);
    this.validateAgainstPolicy(body, policy);

    const documentLookupHash = this.computeDocumentLookupHash(invitation.organizationId, body);
    const vehiclePlate = policy.allowResidentVehiclePlate
      ? (body.vehiclePlate ?? invitation.vehiclePlate ?? null)
      : null;

    const rawPassToken = generateSecureToken();

    const { accessPass } = await this.prisma.$transaction(async (tx) => {
      // The concurrency guard runs FIRST, before any other write. This
      // UPDATE takes a row lock on the invitation; a second, truly
      // concurrent transaction's identical UPDATE blocks until this one
      // commits or rolls back, then re-evaluates its WHERE clause seeing
      // status is already REGISTERED, matching zero rows. Claiming the
      // invitation up front — rather than after creating the
      // Visitor/ConsentRecord/AccessPass — is what actually matters
      // here: AccessPass.invitationId is unique, so if two transactions
      // were both allowed to reach `accessPass.create()` concurrently,
      // the loser would fail with a raw unique-constraint error instead
      // of the clean, expected "already registered" conflict. Only the
      // transaction that wins this UPDATE ever attempts the inserts
      // below.
      const transitioned = await tx.invitation.updateMany({
        where: { id: invitation.id, status: 'PENDING_REGISTRATION' },
        data: { status: 'REGISTERED', registeredAt: now },
      });
      if (transitioned.count === 0) {
        throw new ConflictException('This invitation has already been registered.');
      }

      const visitor = await this.findOrCreateVisitor(
        tx,
        invitation.organizationId,
        body,
        documentLookupHash,
      );

      await tx.consentRecord.create({
        data: {
          organizationId: invitation.organizationId,
          visitorId: visitor.id,
          invitationId: invitation.id,
          consentType: 'DATA_PROCESSING',
          policyVersion: CONSENT_POLICY_VERSION,
          ipAddress: actor.ipAddress ?? null,
          userAgent: actor.userAgent ?? null,
        },
      });

      // A fresh, independently-owned row — never a shared reference to
      // the invitation's RecurrenceRule — matching this registration's
      // existing "copy validFrom/validUntil/maxUses verbatim from
      // invitation to pass" precedent exactly. Created first (like
      // InvitationsService.create) since AccessPassUncheckedCreateInput
      // only exposes recurrenceRuleId, not a nested create.
      const passRecurrenceRule = invitation.recurrenceRule
        ? await tx.recurrenceRule.create({
            data: {
              organizationId: invitation.organizationId,
              daysOfWeek: invitation.recurrenceRule.daysOfWeek,
              startTime: invitation.recurrenceRule.startTime,
              endTime: invitation.recurrenceRule.endTime,
              maxVisits: invitation.recurrenceRule.maxVisits,
            },
          })
        : null;

      const createdPass = await tx.accessPass.create({
        data: {
          organizationId: invitation.organizationId,
          invitationId: invitation.id,
          visitorId: visitor.id,
          unitId: invitation.unitId,
          status: 'ACTIVE',
          tokenHash: hashToken(rawPassToken),
          validFrom: invitation.validFrom,
          validUntil: invitation.validUntil,
          // Copied directly from the invitation — see docs/database.md
          // "AccessPass" for why registration never recomputes this.
          // For RECURRING, maxVisits (if set) IS the pass's total-entry
          // cap — it reuses the exact same useCount/maxUses mechanism
          // that already governs SINGLE_USE/DAY_PASS, rather than a
          // parallel counter.
          maxUses: invitation.recurrenceRule?.maxVisits ?? invitation.maxUses,
          vehiclePlate,
          recurrenceRuleId: passRecurrenceRule?.id ?? null,
        },
      });

      return { visitor, accessPass: createdPass };
    });

    await this.audit.record({
      organizationId: invitation.organizationId,
      actorType: 'SYSTEM',
      action: 'VISITOR_REGISTERED',
      targetType: 'Invitation',
      targetId: invitation.id,
      metadata: { unitId: invitation.unitId },
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
    });
    await this.audit.record({
      organizationId: invitation.organizationId,
      actorType: 'SYSTEM',
      action: 'ACCESS_PASS_CREATED',
      targetType: 'AccessPass',
      targetId: accessPass.id,
      metadata: {
        invitationId: invitation.id,
        unitId: invitation.unitId,
        type: invitation.type,
        validFrom: invitation.validFrom.toISOString(),
        validUntil: invitation.validUntil.toISOString(),
      },
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
    });
    await this.audit.record({
      organizationId: invitation.organizationId,
      actorType: 'SYSTEM',
      action: 'CONSENT_ACCEPTED',
      targetType: 'Invitation',
      targetId: invitation.id,
      metadata: { consentType: 'DATA_PROCESSING', policyVersion: CONSENT_POLICY_VERSION },
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
    });

    await this.notifications.queueAndDispatch({
      organizationId: invitation.organizationId,
      recipientUserId: invitation.createdByUserId,
      type: 'VISITOR_REGISTERED',
      payload: { visitorName: body.fullName, unitLabel: invitation.unit.displayName },
    });

    if (vehiclePlate) {
      // Best-effort, after commit — a plate-recognition side effect,
      // never allowed to fail a registration that has already
      // succeeded. Same placement/error-handling shape as the
      // notification dispatch above and AuditService.record.
      try {
        await this.vehicles.findOrCreateForVisitor(
          invitation.organizationId,
          vehiclePlate,
          accessPass.visitorId,
        );
      } catch (error) {
        this.logger.error(
          `Failed to link vehicle for visitor registration: ${(error as Error).message}`,
        );
      }
    }

    return {
      visitorName: body.fullName,
      organizationName: invitation.organization.name,
      organizationTimezone: invitation.organization.timezone,
      unitLabel: invitation.unit.displayName,
      type: invitation.type as InvitationTypeDto,
      status: computeEffectivePassStatus(accessPass, now),
      validFrom: accessPass.validFrom.toISOString(),
      validUntil: accessPass.validUntil.toISOString(),
      passUrl: `${this.env.APP_URL}/p/${rawPassToken}`,
    };
  }

  /**
   * "Already registered" is a distinct, deterministic 409 — checked
   * before "expired"/"revoked" so a token that's both registered AND
   * past its own expiry still reports the more specific, more useful
   * fact. Everything else collapses into one generic rejection; see
   * RegistrationTokenInvalidException's doc comment for why POST doesn't
   * need to distinguish further than GET /resolve already safely does.
   */
  private assertRegistrable(
    invitation: {
      status: string;
      revokedAt: Date | null;
      registrationTokenExpiresAt: Date;
      unit: { status: string };
    },
    now: Date,
  ): void {
    if (invitation.status === 'REGISTERED') {
      throw new ConflictException('This invitation has already been registered.');
    }
    if (invitation.status === 'REVOKED' || invitation.revokedAt !== null) {
      throw new RegistrationTokenInvalidException();
    }
    if (now.getTime() > invitation.registrationTokenExpiresAt.getTime()) {
      throw new RegistrationTokenInvalidException();
    }
    if (invitation.unit.status !== 'ACTIVE') {
      throw new RegistrationTokenInvalidException();
    }
    // Deliberately no validFrom check: registering before the visit
    // window starts is the normal, expected flow (a visitor registering
    // in advance of tomorrow's visit) — validFrom only ever gates
    // whether the resulting AccessPass reads as ACTIVE vs
    // NOT_ACTIVE_YET, not whether registration itself is allowed. See
    // docs/security.md "Time handling."
  }

  private validateAgainstPolicy(
    body: RegisterVisitorRequest,
    policy: Awaited<ReturnType<typeof resolveOrganizationPolicy>>,
  ): void {
    if (policy.requireVisitorDocument && (!body.documentType || !body.documentNumber)) {
      throw new RegistrationPolicyViolationException(
        'This community requires an identity document to register a visitor.',
      );
    }
    if (policy.requireVisitorDateOfBirth && !body.dateOfBirth) {
      throw new RegistrationPolicyViolationException(
        'This community requires a date of birth to register a visitor.',
      );
    }
    if (policy.requireVisitorPhone && !body.phone) {
      throw new RegistrationPolicyViolationException(
        'This community requires a phone number to register a visitor.',
      );
    }
    if (body.vehiclePlate && !policy.allowResidentVehiclePlate) {
      throw new RegistrationPolicyViolationException(
        'Vehicle plates are not collected by this community.',
      );
    }
  }

  /**
   * Folds organizationId into the HMAC input so the same physical
   * document in two different organizations never produces a comparable
   * hash — see @acceso/security hashIdentityLookup and docs/security.md
   * "Document data security."
   */
  private computeDocumentLookupHash(
    organizationId: string,
    body: RegisterVisitorRequest,
  ): string | null {
    if (!body.documentType || !body.documentNumber) {
      return null;
    }
    const normalized = body.documentNumber.replace(/[\s.-]/g, '').toUpperCase();
    return hashIdentityLookup(
      this.env.IDENTITY_HASH_SECRET,
      `${organizationId}:${body.documentType}:${normalized}`,
    );
  }

  /**
   * Reuses an existing Visitor within the same organization when the
   * submitted document matches one already on file — names are never
   * used as an identity key (two "Juan Perez" visitors are not
   * necessarily the same person, and are never silently merged); only a
   * matching documentLookupHash proves reuse is safe. When no document
   * was collected at all (policy doesn't require one), a fresh Visitor
   * is always created — there is no reliable identity key to reuse by.
   * See docs/database.md "Visitor duplication."
   *
   * On reuse, fullName/phone are refreshed to this registration's
   * self-reported values rather than left frozen at whatever was
   * submitted the first time — both fields are already
   * self-reported/unverified, so keeping stale data from an earlier visit
   * would actively mislead whoever reads the resulting pass, with no
   * offsetting safety benefit (the identity key is the document, not the
   * name).
   */
  private async findOrCreateVisitor(
    tx: Prisma.TransactionClient,
    organizationId: string,
    body: RegisterVisitorRequest,
    documentLookupHash: string | null,
  ) {
    if (documentLookupHash) {
      const existingIdentity = await tx.visitorIdentity.findUnique({
        where: { organizationId_documentLookupHash: { organizationId, documentLookupHash } },
        include: { visitor: true },
      });
      if (existingIdentity) {
        return tx.visitor.update({
          where: { id: existingIdentity.visitorId },
          data: { fullName: body.fullName, phone: body.phone ?? null },
        });
      }
    }

    const visitor = await tx.visitor.create({
      data: { organizationId, fullName: body.fullName, phone: body.phone ?? null },
    });

    if (documentLookupHash && body.documentType && body.documentNumber) {
      const normalized = body.documentNumber.replace(/[\s.-]/g, '').toUpperCase();
      await tx.visitorIdentity.create({
        data: {
          organizationId,
          visitorId: visitor.id,
          documentType: body.documentType,
          documentNumberLast4: normalized.slice(-4) || null,
          documentLookupHash,
          verificationStatus: 'SELF_REPORTED',
        },
      });
    }

    return visitor;
  }
}
