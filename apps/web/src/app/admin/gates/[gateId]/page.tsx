'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@acceso/ui';
import type { GateDetailDto } from '@acceso/types';
import { useAdminOrganizationId } from '@/lib/admin-org-context';
import {
  assignGuardToGate,
  getGate,
  listGuards,
  removeGuardFromGate,
  updateGate,
} from '@/lib/resources';
import { getErrorMessage } from '@/lib/error-messages';
import { Modal } from '@/components/Modal';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { FormField, inputClassName } from '@/components/FormField';
import { LoadingState, ErrorState } from '@/components/PageStates';
import { getDictionary } from '@/i18n/get-dictionary';

const dictionary = getDictionary();
const t = dictionary.admin;

export default function GateDetailPage() {
  const organizationId = useAdminOrganizationId();
  const params = useParams<{ gateId: string }>();
  const [gate, setGate] = useState<GateDetailDto | null>(null);
  const [error, setError] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<string | null>(null);

  async function load() {
    setError(false);
    try {
      setGate(await getGate(organizationId, params.gateId));
    } catch {
      setError(true);
    }
  }

  useEffect(() => {
    // load() sets state asynchronously (after an await, inside its own try/
    // catch), not synchronously in this effect body — this is the standard
    // fetch-on-mount/param-change pattern, not a derived-state sync.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.gateId]);

  if (error) {
    return (
      <ErrorState
        title={t.common.errorTitle}
        retryLabel={t.common.errorRetry}
        onRetry={() => void load()}
      />
    );
  }
  if (!gate) {
    return <LoadingState label={t.common.loading} />;
  }

  return (
    <div>
      <Link
        href="/admin/gates"
        className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700 hover:underline"
      >
        <ArrowLeft size={16} /> {t.gates.backToList}
      </Link>

      <div className="mt-2 flex items-center justify-between">
        <h1 className="text-2xl font-bold text-slate-900">{gate.name}</h1>
        <Button type="button" variant="secondary" onClick={() => setEditOpen(true)}>
          {t.common.edit}
        </Button>
      </div>
      <p className="text-sm text-slate-500">{gate.code}</p>

      <div className="mt-6 flex items-center justify-between">
        <h2 className="text-lg font-semibold text-slate-900">{t.gates.detailGuardsTitle}</h2>
        <Button type="button" onClick={() => setAssignOpen(true)}>
          {t.gates.assignGuard}
        </Button>
      </div>

      {gate.guards.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">{t.gates.detailEmptyGuards}</p>
      ) : (
        <ul className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
          {gate.guards.map((guard) => (
            <li key={guard.membershipId} className="flex items-center justify-between px-4 py-3">
              <div>
                <p className="text-sm font-medium text-slate-900">{guard.fullName}</p>
                <p className="text-xs text-slate-500">{guard.email}</p>
              </div>
              <Button
                type="button"
                variant="danger"
                onClick={() => setRemoveTarget(guard.membershipId)}
              >
                {t.common.remove}
              </Button>
            </li>
          ))}
        </ul>
      )}

      {editOpen && (
        <EditGateModal
          organizationId={organizationId}
          gate={gate}
          onClose={() => setEditOpen(false)}
          onSaved={() => {
            setEditOpen(false);
            void load();
          }}
        />
      )}

      <AssignGuardModal
        open={assignOpen}
        organizationId={organizationId}
        gateId={gate.id}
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
          await removeGuardFromGate(organizationId, gate.id, removeTarget);
          setRemoveTarget(null);
          await load();
        }}
      />
    </div>
  );
}

function EditGateModal({
  organizationId,
  gate,
  onClose,
  onSaved,
}: {
  organizationId: string;
  gate: GateDetailDto;
  onClose: () => void;
  onSaved: () => void;
}) {
  // Lazy-initialized from `gate` once: the parent only mounts this
  // component while the modal is open (see the `editOpen &&` guard at the
  // call site), so a fresh mount — and fresh initial state — happens
  // every time it's reopened. No prop-sync effect needed.
  const [name, setName] = useState(gate.name);
  const [status, setStatus] = useState(gate.status);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await updateGate(organizationId, gate.id, { name, status });
      onSaved();
    } catch (err) {
      setError(getErrorMessage(err, dictionary));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={t.gates.editTitle}>
      <form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-4">
        <FormField label={t.gates.name} htmlFor="edit-gate-name">
          <input
            id="edit-gate-name"
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
            className={inputClassName}
          />
        </FormField>
        <FormField label={t.common.status} htmlFor="edit-gate-status">
          <select
            id="edit-gate-status"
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

function AssignGuardModal({
  open,
  organizationId,
  gateId,
  onClose,
  onAssigned,
}: {
  open: boolean;
  organizationId: string;
  gateId: string;
  onClose: () => void;
  onAssigned: () => void;
}) {
  const [membershipId, setMembershipId] = useState('');
  const [options, setOptions] = useState<
    { membershipId: string; fullName: string; email: string }[]
  >([]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    // Only ACTIVE guards are assignable — see the matching fix/comment on
    // AssignResidentModal in admin/units/[unitId]/page.tsx.
    listGuards(organizationId, { limit: 100, status: 'ACTIVE' }).then((result) => {
      setOptions(
        result.data.map((guard) => ({
          membershipId: guard.membershipId,
          fullName: guard.fullName,
          email: guard.email,
        })),
      );
    });
  }, [open, organizationId]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await assignGuardToGate(organizationId, gateId, membershipId);
      onAssigned();
    } catch (err) {
      setError(getErrorMessage(err, dictionary));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={t.gates.assignGuard}>
      <form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-4">
        <FormField label={t.guards.title} htmlFor="assign-guard">
          <select
            id="assign-guard"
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
