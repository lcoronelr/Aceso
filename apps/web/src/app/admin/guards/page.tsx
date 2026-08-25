'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button, StatusBadge } from '@acceso/ui';
import type { GateDto, GuardMembershipDto } from '@acceso/types';
import { useAdminOrganizationId } from '@/lib/admin-org-context';
import { usePaginatedList } from '@/lib/use-paginated-list';
import { listGates, listGuards, provisionGuard } from '@/lib/resources';
import { getErrorMessage } from '@/lib/error-messages';
import { DataTable } from '@/components/DataTable';
import { Pagination } from '@/components/Pagination';
import { SearchInput } from '@/components/SearchInput';
import { Modal } from '@/components/Modal';
import { FormField, inputClassName } from '@/components/FormField';
import { LoadingState, ErrorState, EmptyState } from '@/components/PageStates';
import { getDictionary } from '@/i18n/get-dictionary';

const dictionary = getDictionary();
const t = dictionary.admin;

export default function GuardsPage() {
  const organizationId = useAdminOrganizationId();
  const router = useRouter();
  const list = usePaginatedList<GuardMembershipDto>(
    (params) => listGuards(organizationId, params),
    organizationId,
  );
  const [addOpen, setAddOpen] = useState(false);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-slate-900">{t.guards.title}</h1>
        <Button type="button" onClick={() => setAddOpen(true)}>
          {t.guards.addButton}
        </Button>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <SearchInput value={list.search} onChange={list.setSearch} placeholder={t.common.search} />
        <select
          value={list.status}
          onChange={(event) => list.setStatus(event.target.value)}
          aria-label={t.common.status}
          className={inputClassName}
        >
          <option value="">{t.common.allStatuses}</option>
          <option value="ACTIVE">{t.common.statusActive}</option>
          <option value="DISABLED">{t.common.statusDisabled}</option>
        </select>
      </div>

      <div className="mt-4">
        {list.loading && <LoadingState label={t.common.loading} />}
        {!list.loading && list.error && (
          <ErrorState
            title={t.common.errorTitle}
            retryLabel={t.common.errorRetry}
            onRetry={list.reload}
          />
        )}
        {!list.loading && !list.error && list.data && list.data.data.length === 0 && (
          <EmptyState title={t.guards.emptyTitle} body={t.guards.emptyBody} />
        )}
        {!list.loading && !list.error && list.data && list.data.data.length > 0 && (
          <>
            <DataTable
              rows={list.data.data}
              rowKey={(guard) => guard.membershipId}
              columns={[
                { key: 'name', header: t.guards.name, render: (guard) => guard.fullName },
                { key: 'email', header: t.guards.email, render: (guard) => guard.email },
                {
                  key: 'gates',
                  header: t.guards.gates,
                  render: (guard) => guard.gates.map((gate) => gate.name).join(', ') || '—',
                },
                {
                  key: 'status',
                  header: t.common.status,
                  render: (guard) => (
                    <StatusBadge
                      tone={guard.status === 'ACTIVE' ? 'authorized' : 'denied'}
                      label={
                        guard.status === 'ACTIVE' ? t.common.statusActive : t.common.statusDisabled
                      }
                    />
                  ),
                },
              ]}
              onRowClick={(guard) => router.push(`/admin/guards/${guard.membershipId}`)}
            />
            <Pagination
              pagination={list.data.pagination}
              onPageChange={list.setPage}
              pageLabel={t.common.page}
              ofLabel={t.common.of}
              previousLabel={t.common.previous}
              nextLabel={t.common.next}
            />
          </>
        )}
      </div>

      <AddGuardModal
        open={addOpen}
        organizationId={organizationId}
        onClose={() => setAddOpen(false)}
        onCreated={() => list.reload()}
      />
    </div>
  );
}

function AddGuardModal({
  open,
  organizationId,
  onClose,
  onCreated,
}: {
  open: boolean;
  organizationId: string;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [gateId, setGateId] = useState('');
  const [gates, setGates] = useState<GateDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<{ activationUrl?: string; alreadyActive: boolean } | null>(
    null,
  );

  useEffect(() => {
    if (!open) return;
    listGates(organizationId, { limit: 100 }).then((res) => setGates(res.data));
  }, [open, organizationId]);

  function reset() {
    setEmail('');
    setFullName('');
    setGateId('');
    setResult(null);
    setError(null);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const response = await provisionGuard(organizationId, {
        email,
        fullName,
        gateId: gateId || undefined,
      });
      setResult({
        activationUrl: response.activation.activationUrl,
        alreadyActive: !response.activation.required,
      });
      onCreated();
    } catch (err) {
      setError(getErrorMessage(err, dictionary));
    } finally {
      setSubmitting(false);
    }
  }

  function handleClose() {
    reset();
    onClose();
  }

  return (
    <Modal open={open} onClose={handleClose} title={t.guards.addTitle}>
      {result ? (
        <div className="flex flex-col gap-4">
          {result.alreadyActive ? (
            <p className="text-sm text-slate-700">{t.residents.alreadyActiveUser}</p>
          ) : (
            <div>
              <p className="text-sm text-slate-700">{t.residents.activationCreated}</p>
              {result.activationUrl && (
                <div className="mt-2">
                  <p className="text-xs font-medium text-slate-500">
                    {t.residents.activationLinkLabel}
                  </p>
                  <p className="mt-1 break-all rounded bg-slate-100 p-2 text-xs text-slate-700">
                    {result.activationUrl}
                  </p>
                </div>
              )}
            </div>
          )}
          <div className="flex justify-end">
            <Button type="button" onClick={handleClose}>
              {t.common.close}
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-4">
          <FormField label={t.guards.fullName} htmlFor="guard-name">
            <input
              id="guard-name"
              required
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              className={inputClassName}
            />
          </FormField>
          <FormField label={t.guards.email} htmlFor="guard-email">
            <input
              id="guard-email"
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className={inputClassName}
            />
          </FormField>
          <FormField label={t.guards.assignGateOptional} htmlFor="guard-gate">
            <select
              id="guard-gate"
              value={gateId}
              onChange={(event) => setGateId(event.target.value)}
              className={inputClassName}
            >
              <option value="">—</option>
              {gates.map((gate) => (
                <option key={gate.id} value={gate.id}>
                  {gate.name}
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
            <Button type="button" variant="secondary" onClick={handleClose} disabled={submitting}>
              {t.common.cancel}
            </Button>
            <Button type="submit" disabled={submitting}>
              {t.common.add}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
