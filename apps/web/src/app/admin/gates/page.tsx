'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button, StatusBadge } from '@acceso/ui';
import type { GateDto } from '@acceso/types';
import { useAdminOrganizationId } from '@/lib/admin-org-context';
import { usePaginatedList } from '@/lib/use-paginated-list';
import { createGate, listGates } from '@/lib/resources';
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

export default function GatesPage() {
  const organizationId = useAdminOrganizationId();
  const router = useRouter();
  const list = usePaginatedList<GateDto>(
    (params) => listGates(organizationId, params),
    organizationId,
  );
  const [createOpen, setCreateOpen] = useState(false);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-slate-900">{t.gates.title}</h1>
        <Button type="button" onClick={() => setCreateOpen(true)}>
          {t.gates.createButton}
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
          <option value="INACTIVE">{t.common.statusInactive}</option>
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
          <EmptyState title={t.gates.emptyTitle} body={t.gates.emptyBody} />
        )}
        {!list.loading && !list.error && list.data && list.data.data.length > 0 && (
          <>
            <DataTable
              rows={list.data.data}
              rowKey={(gate) => gate.id}
              columns={[
                { key: 'code', header: t.gates.code, render: (gate) => gate.code },
                { key: 'name', header: t.gates.name, render: (gate) => gate.name },
                {
                  key: 'guardCount',
                  header: t.gates.guardCount,
                  render: (gate) => gate.guardCount,
                },
                {
                  key: 'status',
                  header: t.common.status,
                  render: (gate) => (
                    <StatusBadge
                      tone={gate.status === 'ACTIVE' ? 'authorized' : 'neutral'}
                      label={
                        gate.status === 'ACTIVE' ? t.common.statusActive : t.common.statusInactive
                      }
                    />
                  ),
                },
              ]}
              onRowClick={(gate) => router.push(`/admin/gates/${gate.id}`)}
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

      <CreateGateModal
        open={createOpen}
        organizationId={organizationId}
        onClose={() => setCreateOpen(false)}
        onCreated={() => {
          setCreateOpen(false);
          list.reload();
        }}
      />
    </div>
  );
}

function CreateGateModal({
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
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await createGate(organizationId, { code, name });
      setCode('');
      setName('');
      onCreated();
    } catch (err) {
      setError(getErrorMessage(err, dictionary));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={t.gates.createTitle}>
      <form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-4">
        <FormField label={t.gates.code} htmlFor="gate-code" help={t.gates.codeHelp}>
          <input
            id="gate-code"
            required
            value={code}
            onChange={(event) => setCode(event.target.value)}
            className={inputClassName}
          />
        </FormField>
        <FormField label={t.gates.name} htmlFor="gate-name">
          <input
            id="gate-name"
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
            className={inputClassName}
          />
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
            {t.common.create}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
