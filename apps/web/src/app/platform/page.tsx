'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@acceso/ui';
import type { PlatformOrganizationSummaryDto } from '@acceso/types';
import { createPlatformOrganization, listPlatformOrganizations } from '@/lib/resources';
import { usePolling } from '@/lib/use-polling';
import { getErrorMessage } from '@/lib/error-messages';
import { DataTable } from '@/components/DataTable';
import { Modal } from '@/components/Modal';
import { FormField, inputClassName } from '@/components/FormField';
import { LoadingState, ErrorState, EmptyState } from '@/components/PageStates';
import { getDictionary } from '@/i18n/get-dictionary';

const dictionary = getDictionary();
const t = dictionary.platform;

export default function PlatformBoardPage() {
  const router = useRouter();
  const [organizations, setOrganizations] = useState<PlatformOrganizationSummaryDto[] | null>(null);
  const [error, setError] = useState(false);
  const [addOpen, setAddOpen] = useState(false);

  function load() {
    listPlatformOrganizations()
      .then((result) => {
        setOrganizations(result);
        setError(false);
      })
      .catch(() => setError(true));
  }

  useEffect(load, []);
  usePolling(load);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-slate-900">{t.board.title}</h1>
        <Button type="button" onClick={() => setAddOpen(true)}>
          {t.board.addButton}
        </Button>
      </div>

      <div className="mt-4">
        {organizations === null && !error && <LoadingState label={t.common.loading} />}
        {error && (
          <ErrorState title={t.common.errorTitle} retryLabel={t.common.errorRetry} onRetry={load} />
        )}
        {organizations !== null && !error && organizations.length === 0 && (
          <EmptyState title={t.board.empty} body="" />
        )}
        {organizations !== null && !error && organizations.length > 0 && (
          <DataTable
            rows={organizations}
            rowKey={(row) => row.id}
            onRowClick={(row) => router.push(`/platform/${row.id}`)}
            columns={[
              { key: 'name', header: t.board.name, render: (row) => row.name },
              { key: 'units', header: t.board.units, render: (row) => row.unitsCount },
              {
                key: 'residents',
                header: t.board.residents,
                render: (row) => row.residentsCount,
              },
              { key: 'guards', header: t.board.guards, render: (row) => row.guardsCount },
              {
                key: 'entriesToday',
                header: t.board.entriesToday,
                render: (row) => row.entriesToday,
              },
            ]}
          />
        )}
      </div>

      <AddOrganizationModal open={addOpen} onClose={() => setAddOpen(false)} onCreated={load} />
    </div>
  );
}

function AddOrganizationModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [name, setName] = useState('');
  const [adminFullName, setAdminFullName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<{
    activationUrl?: string;
    adminFullName: string;
    adminEmail: string;
  } | null>(null);

  function reset() {
    setName('');
    setAdminFullName('');
    setAdminEmail('');
    setResult(null);
    setError(null);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const response = await createPlatformOrganization({ name, adminFullName, adminEmail });
      setResult({
        activationUrl: response.activation.activationUrl,
        adminFullName: response.admin.fullName,
        adminEmail: response.admin.email,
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
    <Modal open={open} onClose={handleClose} title={t.board.addTitle}>
      {result ? (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-slate-700">{t.board.activationCreated}</p>
          <p className="text-sm text-slate-700">
            {t.board.newAdminLabel} <strong>{result.adminFullName}</strong> ({result.adminEmail})
          </p>
          {result.activationUrl && (
            <div>
              <p className="text-xs font-medium text-slate-500">{t.board.activationLinkLabel}</p>
              <p className="mt-1 break-all rounded bg-slate-100 p-2 text-xs text-slate-700">
                {result.activationUrl}
              </p>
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
          <FormField label={t.board.orgName} htmlFor="org-name">
            <input
              id="org-name"
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
              className={inputClassName}
            />
          </FormField>
          <FormField label={t.board.adminFullName} htmlFor="org-admin-name">
            <input
              id="org-admin-name"
              required
              value={adminFullName}
              onChange={(event) => setAdminFullName(event.target.value)}
              className={inputClassName}
            />
          </FormField>
          <FormField label={t.board.adminEmail} htmlFor="org-admin-email">
            <input
              id="org-admin-email"
              type="email"
              required
              value={adminEmail}
              onChange={(event) => setAdminEmail(event.target.value)}
              className={inputClassName}
            />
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
