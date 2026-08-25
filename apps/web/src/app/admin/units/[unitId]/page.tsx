'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@acceso/ui';
import type { AccessEventDto, AccessEventType, UnitDetailDto } from '@acceso/types';
import { useAdminOrganizationId } from '@/lib/admin-org-context';
import {
  assignResidentToUnit,
  getUnit,
  listAccessEvents,
  listResidents,
  removeResidentFromUnit,
  updateUnit,
} from '@/lib/resources';
import { getErrorMessage } from '@/lib/error-messages';
import { formatInTimeZone } from '@/lib/timezone';
import { usePolling } from '@/lib/use-polling';
import { Modal } from '@/components/Modal';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { FormField, inputClassName } from '@/components/FormField';
import { LoadingState, ErrorState } from '@/components/PageStates';
import { getDictionary } from '@/i18n/get-dictionary';

const dictionary = getDictionary();
const t = dictionary.admin;

function eventTypeLabel(eventType: AccessEventType): string {
  switch (eventType) {
    case 'ENTRY':
    case 'MANUAL_ENTRY':
      return t.access.eventTypeEntry;
    case 'EXIT':
    case 'MANUAL_EXIT':
      return t.access.eventTypeExit;
    case 'DENIED':
      return t.access.eventTypeDenied;
  }
}

const RELATIONSHIP_TYPES = ['OWNER', 'TENANT', 'FAMILY_MEMBER', 'AUTHORIZED_OCCUPANT', 'OTHER'];

export default function UnitDetailPage() {
  const organizationId = useAdminOrganizationId();
  const params = useParams<{ unitId: string }>();
  const [unit, setUnit] = useState<UnitDetailDto | null>(null);
  const [error, setError] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<string | null>(null);
  const [recentActivity, setRecentActivity] = useState<AccessEventDto[] | null>(null);

  async function load() {
    setError(false);
    try {
      setUnit(await getUnit(organizationId, params.unitId));
    } catch {
      setError(true);
    }
  }

  function loadRecentActivity() {
    listAccessEvents(organizationId, { unitId: params.unitId, limit: 5 })
      .then((result) => setRecentActivity(result.data))
      .catch(() => setRecentActivity([]));
  }

  useEffect(() => {
    // load() sets state asynchronously (after an await, inside its own try/
    // catch), not synchronously in this effect body — this is the standard
    // fetch-on-mount/param-change pattern, not a derived-state sync.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    loadRecentActivity();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.unitId]);
  usePolling(loadRecentActivity);

  if (error) {
    return (
      <ErrorState
        title={t.common.errorTitle}
        retryLabel={t.common.errorRetry}
        onRetry={() => void load()}
      />
    );
  }
  if (!unit) {
    return <LoadingState label={t.common.loading} />;
  }

  return (
    <div>
      <Link
        href="/admin/units"
        className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700 hover:underline"
      >
        <ArrowLeft size={16} /> {t.units.backToList}
      </Link>

      <div className="mt-2 flex items-center justify-between">
        <h1 className="text-2xl font-bold text-slate-900">{unit.displayName}</h1>
        <Button type="button" variant="secondary" onClick={() => setEditOpen(true)}>
          {t.common.edit}
        </Button>
      </div>
      <p className="text-sm text-slate-500">{unit.code}</p>

      <div className="mt-6 flex items-center justify-between">
        <h2 className="text-lg font-semibold text-slate-900">{t.units.detailResidentsTitle}</h2>
        <Button type="button" onClick={() => setAssignOpen(true)}>
          {t.units.assignResident}
        </Button>
      </div>

      {unit.residents.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">{t.units.detailEmptyResidents}</p>
      ) : (
        <ul className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
          {unit.residents.map((resident) => (
            <li key={resident.membershipId} className="flex items-center justify-between px-4 py-3">
              <div>
                <p className="text-sm font-medium text-slate-900">{resident.fullName}</p>
                <p className="text-xs text-slate-500">
                  {resident.email} · {resident.relationshipType}
                  {resident.isPrimary ? ` · ${t.units.isPrimary}` : ''}
                </p>
              </div>
              <Button
                type="button"
                variant="danger"
                onClick={() => setRemoveTarget(resident.membershipId)}
              >
                {t.common.remove}
              </Button>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-6">
        <h2 className="text-lg font-semibold text-slate-900">{t.units.recentActivityTitle}</h2>
        {recentActivity === null && <LoadingState label={t.common.loading} />}
        {recentActivity !== null && recentActivity.length === 0 && (
          <p className="mt-2 text-sm text-slate-500">{t.units.recentActivityEmpty}</p>
        )}
        {recentActivity !== null && recentActivity.length > 0 && (
          <ul className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
            {recentActivity.map((event) => (
              <li key={event.id} className="flex items-center justify-between px-4 py-3 text-sm">
                <div>
                  <p className="font-medium text-slate-900">{event.visitorName}</p>
                  <p className="text-xs text-slate-500">
                    {eventTypeLabel(event.eventType)} · {event.gateName}
                  </p>
                </div>
                <span className="text-xs text-slate-500">
                  {formatInTimeZone(event.occurredAt, event.organizationTimezone)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {editOpen && (
        <EditUnitModal
          organizationId={organizationId}
          unit={unit}
          onClose={() => setEditOpen(false)}
          onSaved={() => {
            setEditOpen(false);
            void load();
          }}
        />
      )}

      <AssignResidentModal
        open={assignOpen}
        organizationId={organizationId}
        unitId={unit.id}
        onClose={() => setAssignOpen(false)}
        onAssigned={() => {
          setAssignOpen(false);
          void load();
        }}
      />

      <ConfirmDialog
        open={removeTarget !== null}
        title={t.common.confirmRemoveTitle}
        body={t.common.confirmRemoveBody}
        confirmLabel={t.common.confirmButton}
        cancelLabel={t.common.cancel}
        onCancel={() => setRemoveTarget(null)}
        onConfirm={async () => {
          if (!removeTarget) return;
          await removeResidentFromUnit(organizationId, unit.id, removeTarget);
          setRemoveTarget(null);
          await load();
        }}
      />
    </div>
  );
}

function EditUnitModal({
  organizationId,
  unit,
  onClose,
  onSaved,
}: {
  organizationId: string;
  unit: UnitDetailDto;
  onClose: () => void;
  onSaved: () => void;
}) {
  // Lazy-initialized from `unit` once: the parent only mounts this
  // component while the modal is open (see the `editOpen &&` guard at the
  // call site), so a fresh mount — and therefore fresh initial state —
  // happens every time it's reopened. No prop-sync effect needed.
  const [displayName, setDisplayName] = useState(unit.displayName);
  const [status, setStatus] = useState(unit.status);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await updateUnit(organizationId, unit.id, { displayName, status });
      onSaved();
    } catch (err) {
      setError(getErrorMessage(err, dictionary));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={t.units.editTitle}>
      <form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-4">
        <FormField label={t.units.displayName} htmlFor="edit-unit-name">
          <input
            id="edit-unit-name"
            required
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
            className={inputClassName}
          />
        </FormField>
        <FormField label={t.common.status} htmlFor="edit-unit-status">
          <select
            id="edit-unit-status"
            value={status}
            onChange={(event) => setStatus(event.target.value as 'ACTIVE' | 'INACTIVE')}
            className={inputClassName}
          >
            <option value="ACTIVE">{t.common.statusActive}</option>
            <option value="INACTIVE">{t.common.statusInactive}</option>
          </select>
        </FormField>
        {error && (
          <p role="alert" className="text-sm text-danger-600">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-3">
          <Button type="button" variant="secondary" onClick={onClose} disabled={submitting}>
            {t.common.cancel}
          </Button>
          <Button type="submit" disabled={submitting}>
            {t.common.save}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function AssignResidentModal({
  open,
  organizationId,
  unitId,
  onClose,
  onAssigned,
}: {
  open: boolean;
  organizationId: string;
  unitId: string;
  onClose: () => void;
  onAssigned: () => void;
}) {
  const [membershipId, setMembershipId] = useState('');
  const [relationshipType, setRelationshipType] = useState('OWNER');
  const [isPrimary, setIsPrimary] = useState(false);
  const [options, setOptions] = useState<
    { membershipId: string; fullName: string; email: string }[]
  >([]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    // Only ACTIVE residents are assignable — a deactivated resident showing
    // up as pickable here led to a confusing generic "not found" error on
    // submit (assignToUnit's own lookup is intentionally ACTIVE-only, see
    // ResidentsService.assignToUnit), never a clear "this resident is
    // deactivated" message.
    listResidents(organizationId, { limit: 100, status: 'ACTIVE' }).then((result) => {
      setOptions(
        result.data.map((resident) => ({
          membershipId: resident.membershipId,
          fullName: resident.fullName,
          email: resident.email,
        })),
      );
    });
  }, [open, organizationId]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await assignResidentToUnit(organizationId, unitId, {
        membershipId,
        relationshipType,
        isPrimary,
      });
      onAssigned();
    } catch (err) {
      setError(getErrorMessage(err, dictionary));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={t.units.assignResident}>
      <form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-4">
        <FormField label={t.residents.title} htmlFor="assign-resident">
          <select
            id="assign-resident"
            required
            value={membershipId}
            onChange={(event) => setMembershipId(event.target.value)}
            className={inputClassName}
          >
            <option value="" disabled>
              —
            </option>
            {options.map((option) => (
              <option key={option.membershipId} value={option.membershipId}>
                {option.fullName} ({option.email})
              </option>
            ))}
          </select>
        </FormField>
        <FormField label={t.units.relationshipType} htmlFor="assign-relationship">
          <select
            id="assign-relationship"
            value={relationshipType}
            onChange={(event) => setRelationshipType(event.target.value)}
            className={inputClassName}
          >
            {RELATIONSHIP_TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </FormField>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={isPrimary}
            onChange={(event) => setIsPrimary(event.target.checked)}
          />
          {t.units.isPrimary}
        </label>
        {error && (
          <p role="alert" className="text-sm text-danger-600">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-3">
          <Button type="button" variant="secondary" onClick={onClose} disabled={submitting}>
            {t.common.cancel}
          </Button>
          <Button type="submit" disabled={submitting || !membershipId}>
            {t.common.assign}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
