import { ConflictException, HttpException, Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import type { ResidentRelationshipType } from '@acceso/database';
import type {
  ResidentImportResultDto,
  ResidentImportRowDto,
  ResidentImportRowError,
} from '@acceso/types';
import { RESIDENT_IMPORT_MAX_ROWS } from '@acceso/validation';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { parseCsv } from '../common/csv.util.js';
import { ResidentsService } from './residents.service.js';

interface ActorContext {
  userId: string;
  ipAddress?: string | null;
  requestId?: string | null;
}

type Column = 'unitCode' | 'unitName' | 'residentName' | 'residentEmail' | 'relationship';

/** Spanish template headers first; English accepted too. Matched without accents/case. */
const HEADERS: Record<Column, string[]> = {
  unitCode: ['codigo_vivienda', 'unit_code'],
  unitName: ['nombre_vivienda', 'unit_name'],
  residentName: ['nombre_residente', 'resident_name'],
  residentEmail: ['correo_residente', 'resident_email'],
  relationship: ['relacion', 'relationship'],
};

const RELATIONSHIPS: Record<string, ResidentRelationshipType> = {
  propietario: 'OWNER',
  propietaria: 'OWNER',
  dueno: 'OWNER',
  owner: 'OWNER',
  inquilino: 'TENANT',
  inquilina: 'TENANT',
  arrendatario: 'TENANT',
  tenant: 'TENANT',
  familiar: 'FAMILY_MEMBER',
  family_member: 'FAMILY_MEMBER',
  family: 'FAMILY_MEMBER',
  ocupante: 'AUTHORIZED_OCCUPANT',
  ocupante_autorizado: 'AUTHORIZED_OCCUPANT',
  authorized_occupant: 'AUTHORIZED_OCCUPANT',
  otro: 'OTHER',
  other: 'OTHER',
};

const email = z.string().email().max(254);

function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

interface ParsedRow {
  line: number;
  unitCode: string;
  unitName: string;
  residentName: string;
  email: string;
  relationship: ResidentRelationshipType;
}

/** What is known about one email address, from the database plus earlier rows. */
interface Person {
  userId?: string;
  membershipId?: string;
  role?: string;
  membershipStatus?: string;
  canJoin: boolean;
  /** unitId (or planned unit code) values this person is actively linked to. */
  links: Set<string>;
}

/**
 * Administrator CSV import of homes and residents. Reuses the normal
 * provisioning path (ResidentsService.provision / assignToUnit), so
 * memberships, activation tokens, and audit events are exactly what the
 * single-resident form produces. Rows are applied one at a time: a bad row
 * never blocks the others, and re-running the same file after a partial
 * failure only does what is still missing (homes by code, accounts by
 * email, and links are all looked up first), so it cannot create duplicate
 * accounts, memberships, or activation emails.
 */
function prismaCode(error: unknown): string | undefined {
  return typeof error === 'object' && error && 'code' in error && typeof error.code === 'string'
    ? error.code
    : undefined;
}

/**
 * A failure caused by this row's data (Prisma P2xxx request errors, or a
 * domain exception from provisioning), as opposed to a systemic failure
 * (connection, P1xxx, unexpected errors) that would affect every later row.
 */
function isRowLevelError(error: unknown): boolean {
  return /^P2\d{3}$/.test(prismaCode(error) ?? '') || error instanceof HttpException;
}

function errorName(error: unknown): string {
  return prismaCode(error) ?? (error instanceof Error ? error.name : 'unknown');
}

/** A systemic failure after part of the row committed; carries that partial outcome. */
class ImportStopped extends Error {
  constructor(public readonly outcome: ResidentImportRowDto) {
    super('IMPORT_STOPPED');
  }
}

function notProcessed(row: { line: number; unitCode: string }): ResidentImportRowDto {
  return {
    line: row.line,
    unitCode: row.unitCode,
    unitAction: null,
    residentAction: null,
    status: 'ERROR',
    error: 'NOT_PROCESSED',
  };
}

@Injectable()
export class ResidentImportService {
  private readonly logger = new Logger('ResidentImport');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly residents: ResidentsService,
  ) {}

  async run(
    organizationId: string,
    input: { csv: string; dryRun: boolean; sendActivationEmails: boolean },
    actor: ActorContext,
  ): Promise<ResidentImportResultDto> {
    const result: ResidentImportResultDto = {
      dryRun: input.dryRun,
      totals: {
        rows: 0,
        unitsCreated: 0,
        residentsCreated: 0,
        residentsAdded: 0,
        linksCreated: 0,
        unchanged: 0,
        errors: 0,
        notProcessed: 0,
        activationsNeeded: 0,
        activationEmailsSent: 0,
        activationEmailsFailed: 0,
      },
      rows: [],
    };

    const table = parseCsv(input.csv);
    const header = (table[0] ?? []).map(normalize);
    const index = Object.fromEntries(
      (Object.keys(HEADERS) as Column[]).map((column) => [
        column,
        header.findIndex((name) => HEADERS[column].includes(name)),
      ]),
    ) as Record<Column, number>;
    if (index.unitCode < 0 || index.unitName < 0)
      return { ...result, fileError: 'MISSING_COLUMNS' };
    const body = table.slice(1);
    if (body.length === 0) return { ...result, fileError: 'NO_ROWS' };
    if (body.length > RESIDENT_IMPORT_MAX_ROWS) return { ...result, fileError: 'TOO_MANY_ROWS' };

    const cell = (cells: string[], column: Column) =>
      index[column] >= 0 ? (cells[index[column]] ?? '').trim() : '';
    const parsed = body.map((cells, i) => this.parseRow(i + 2, (column) => cell(cells, column)));

    const isParsed = (row: ParsedRow | ResidentImportRowDto): row is ParsedRow =>
      'relationship' in row;
    const validRows = parsed.filter(isParsed);
    const units = await this.loadUnits(organizationId, validRows);
    const people = await this.loadPeople(organizationId, validRows);
    const seen = new Set<string>();

    for (const row of parsed) {
      result.totals.rows++;
      let outcome: ResidentImportRowDto;
      if (result.stoppedAtLine !== undefined) {
        outcome = notProcessed(row);
      } else if (!isParsed(row)) {
        outcome = row;
      } else {
        // The whole row (home and resident) is inside this boundary, so one
        // row's failure is reported against that row instead of aborting
        // the request after earlier rows already committed.
        try {
          outcome = await this.applyRow(
            organizationId,
            row,
            { units, people, seen },
            input,
            actor,
            result,
          );
        } catch (error) {
          this.logger.warn(`Import row ${row.line} failed: ${errorName(error)}`);
          if (error instanceof ImportStopped) {
            result.stoppedAtLine = row.line;
            outcome = error.outcome;
          } else if (isRowLevelError(error)) {
            outcome = { ...notProcessed(row), error: 'FAILED' };
          } else {
            // Systemic (database unreachable, unexpected error): stop rather
            // than report later rows as if they had been attempted.
            result.stoppedAtLine = row.line;
            outcome = notProcessed(row);
          }
        }
      }
      if (outcome.error === 'NOT_PROCESSED') result.totals.notProcessed++;
      else if (outcome.status === 'ERROR') result.totals.errors++;
      if (outcome.status === 'UNCHANGED') result.totals.unchanged++;
      result.rows.push(outcome);
    }

    if (!input.dryRun) {
      // Counts only: no names, emails, or home codes in the audit trail.
      await this.audit.record({
        organizationId,
        actorType: 'USER',
        actorId: actor.userId,
        action: 'RESIDENT_IMPORT_COMPLETED',
        metadata: {
          ...result.totals,
          sendActivationEmails: input.sendActivationEmails,
          stopped: result.stoppedAtLine !== undefined,
        },
        ipAddress: actor.ipAddress,
        requestId: actor.requestId,
      });
    }
    return result;
  }

  private parseRow(
    line: number,
    cell: (column: Column) => string,
  ): ParsedRow | ResidentImportRowDto {
    const unitCode = cell('unitCode');
    const fail = (error: ResidentImportRowError): ResidentImportRowDto => ({
      line,
      unitCode,
      unitAction: null,
      residentAction: null,
      status: 'ERROR',
      error,
    });
    const unitName = cell('unitName');
    const residentName = cell('residentName');
    const address = cell('residentEmail').toLowerCase();
    const relationshipText = normalize(cell('relationship'));

    if (!unitCode) return fail('MISSING_UNIT_CODE');
    if (!unitName) return fail('MISSING_UNIT_NAME');
    if (unitCode.length > 64 || unitName.length > 200 || residentName.length > 200)
      return fail('FIELD_TOO_LONG');
    if (address && !residentName) return fail('MISSING_RESIDENT_NAME');
    if (residentName && !address) return fail('MISSING_RESIDENT_EMAIL');
    if (address && !email.safeParse(address).success) return fail('INVALID_EMAIL');
    const relationship = relationshipText ? RELATIONSHIPS[relationshipText] : 'OWNER';
    if (!relationship) return fail('INVALID_RELATIONSHIP');
    return { line, unitCode, unitName, residentName, email: address, relationship };
  }

  private async loadUnits(organizationId: string, rows: ParsedRow[]) {
    const existing = await this.prisma.unit.findMany({
      where: { organizationId, code: { in: [...new Set(rows.map((row) => row.unitCode))] } },
      select: { id: true, code: true, status: true },
    });
    return new Map(existing.map((unit) => [unit.code, { id: unit.id, status: unit.status }]));
  }

  private async loadPeople(organizationId: string, rows: ParsedRow[]) {
    const emails = [...new Set(rows.map((row) => row.email).filter(Boolean))];
    const users = await this.prisma.user.findMany({
      where: { email: { in: emails } },
      include: {
        memberships: { where: { organizationId } },
        residentUnitMemberships: {
          where: { organizationId, status: 'ACTIVE' },
          select: { unitId: true },
        },
      },
    });
    return new Map<string, Person>(
      users.map((user) => {
        const membership = user.memberships[0];
        return [
          user.email,
          {
            userId: user.id,
            membershipId: membership?.id,
            role: membership?.role,
            membershipStatus: membership?.status,
            canJoin: user.status === 'ACTIVE' && user.passwordHash !== null,
            links: new Set(user.residentUnitMemberships.map((link) => link.unitId)),
          },
        ];
      }),
    );
  }

  private async applyRow(
    organizationId: string,
    row: ParsedRow,
    state: {
      units: Map<string, { id: string; status: string }>;
      people: Map<string, Person>;
      seen: Set<string>;
    },
    input: { dryRun: boolean; sendActivationEmails: boolean },
    actor: ActorContext,
    result: ResidentImportResultDto,
  ): Promise<ResidentImportRowDto> {
    const outcome: ResidentImportRowDto = {
      line: row.line,
      unitCode: row.unitCode,
      unitAction: null,
      residentAction: null,
      status: 'UNCHANGED',
    };
    const fail = (error: ResidentImportRowError) => ({
      ...outcome,
      status: 'ERROR' as const,
      error,
    });

    const key = `${row.unitCode}\u0000${row.email}`;
    if (state.seen.has(key)) return fail('DUPLICATE_ROW');
    state.seen.add(key);

    // Home: matched by code; an existing home's name is left as it is.
    let unit = state.units.get(row.unitCode);
    if (unit && unit.status !== 'ACTIVE') return fail('UNIT_INACTIVE');
    if (unit) {
      outcome.unitAction = 'EXISTS';
    } else if (input.dryRun) {
      unit = { id: `planned:${row.unitCode}`, status: 'ACTIVE' };
      state.units.set(row.unitCode, unit);
      outcome.unitAction = 'CREATE';
      outcome.status = 'OK';
      result.totals.unitsCreated++;
    } else {
      const created = await this.createUnit(organizationId, row, actor);
      unit = { id: created.id, status: created.status };
      state.units.set(row.unitCode, unit);
      // Created concurrently by someone else: re-check it like any existing home.
      if (unit.status !== 'ACTIVE') return fail('UNIT_INACTIVE');
      outcome.unitAction = created.created ? 'CREATE' : 'EXISTS';
      if (created.created) {
        outcome.status = 'OK';
        result.totals.unitsCreated++;
      }
    }
    if (!row.email) return outcome;

    // Resident: matched by email.
    const person = state.people.get(row.email);
    let action: NonNullable<ResidentImportRowDto['residentAction']>;
    if (person?.membershipId) {
      if (person.role !== 'RESIDENT') return fail('MEMBER_WITH_OTHER_ROLE');
      if (person.membershipStatus !== 'ACTIVE') return fail('MEMBERSHIP_DISABLED');
      action = person.links.has(unit.id) ? 'ALREADY_LINKED' : 'LINK';
    } else if (person && !person.canJoin) {
      return fail('ACCOUNT_PENDING_ELSEWHERE');
    } else {
      action = person ? 'ADD' : 'CREATE';
    }
    outcome.residentAction = action;
    if (action === 'ALREADY_LINKED') return outcome;

    if (!input.dryRun) {
      try {
        outcome.activationEmail = await this.applyResident(
          organizationId,
          row,
          unit.id,
          action,
          person,
          input,
          actor,
          state,
          result,
        );
      } catch (error) {
        if (!(error instanceof ConflictException)) {
          // Keep what this row already committed (e.g. its new home) in the report.
          this.logger.warn(`Import row ${row.line} failed: ${errorName(error)}`);
          if (isRowLevelError(error)) return fail('FAILED');
          throw new ImportStopped(fail('FAILED'));
        }
        // The account or membership changed since the file was read (e.g. a
        // concurrent import). Re-check eligibility from the database and
        // finish only what is still missing, never creating a duplicate.
        const fresh = (await this.loadPeople(organizationId, [row])).get(row.email);
        if (fresh) state.people.set(row.email, fresh);
        if (
          fresh?.membershipId &&
          fresh.role === 'RESIDENT' &&
          fresh.membershipStatus === 'ACTIVE'
        ) {
          outcome.residentAction = fresh.links.has(unit.id) ? 'ALREADY_LINKED' : 'LINK';
          if (outcome.residentAction === 'ALREADY_LINKED') return outcome;
          await this.applyResident(
            organizationId,
            row,
            unit.id,
            'LINK',
            fresh,
            input,
            actor,
            state,
            result,
          );
          action = 'LINK';
        } else if (fresh && !fresh.canJoin && !fresh.membershipId) {
          return fail('ACCOUNT_PENDING_ELSEWHERE');
        } else {
          return fail('CHANGED_DURING_IMPORT');
        }
      }
    } else {
      const planned = person ?? { canJoin: true, links: new Set<string>() };
      planned.membershipId ??= `planned:${row.email}`;
      planned.role = 'RESIDENT';
      planned.membershipStatus = 'ACTIVE';
      planned.links.add(unit.id);
      state.people.set(row.email, planned);
      if (action === 'CREATE') result.totals.activationsNeeded++;
    }

    if (action === 'CREATE') result.totals.residentsCreated++;
    if (action === 'ADD') result.totals.residentsAdded++;
    result.totals.linksCreated++;
    outcome.residentAction = action;
    outcome.status = 'OK';
    return outcome;
  }

  private async applyResident(
    organizationId: string,
    row: ParsedRow,
    unitId: string,
    action: 'CREATE' | 'ADD' | 'LINK',
    person: Person | undefined,
    input: { sendActivationEmails: boolean },
    actor: ActorContext,
    state: { people: Map<string, Person> },
    result: ResidentImportResultDto,
  ): Promise<ResidentImportRowDto['activationEmail']> {
    if (action === 'LINK') {
      await this.residents.assignToUnit(
        organizationId,
        unitId,
        person!.membershipId!,
        row.relationship,
        false,
        actor,
      );
      person!.links.add(unitId);
      return undefined;
    }
    const provisioned = await this.residents.provision(
      organizationId,
      {
        email: row.email,
        fullName: row.residentName,
        unitId,
        relationshipType: row.relationship,
        isPrimary: false,
      },
      actor,
      { deliverActivation: input.sendActivationEmails },
    );
    state.people.set(row.email, {
      userId: provisioned.membership.userId,
      membershipId: provisioned.membership.membershipId,
      role: 'RESIDENT',
      membershipStatus: 'ACTIVE',
      canJoin: true,
      links: new Set([unitId]),
    });
    if (!provisioned.activation.required) return undefined;
    result.totals.activationsNeeded++;
    const status = provisioned.activation.deliveryStatus;
    if (status === 'SENT' || status === 'DEVELOPMENT') {
      result.totals.activationEmailsSent++;
      return 'SENT';
    }
    if (status === 'MANUAL') return 'MANUAL';
    if (status === 'FAILED') {
      // The account exists; re-importing will not email again. Send it from
      // the resident's profile ("resend activation").
      result.totals.activationEmailsFailed++;
      return 'FAILED';
    }
    return 'NOT_SENT';
  }

  private async createUnit(organizationId: string, row: ParsedRow, actor: ActorContext) {
    try {
      const unit = await this.prisma.unit.create({
        data: { organizationId, code: row.unitCode, displayName: row.unitName },
      });
      await this.audit.record({
        organizationId,
        actorType: 'USER',
        actorId: actor.userId,
        action: 'UNIT_CREATED',
        targetType: 'Unit',
        targetId: unit.id,
        metadata: { code: unit.code, displayName: unit.displayName, source: 'import' },
        ipAddress: actor.ipAddress,
        requestId: actor.requestId,
      });
      return { id: unit.id, status: unit.status as string, created: true };
    } catch (error) {
      // Created concurrently since the file was read: report the existing
      // home (not as newly created) and let the caller re-check its status.
      if (prismaCode(error) === 'P2002') {
        const existing = await this.prisma.unit.findUniqueOrThrow({
          where: { organizationId_code: { organizationId, code: row.unitCode } },
        });
        return { id: existing.id, status: existing.status as string, created: false };
      }
      throw error;
    }
  }
}
