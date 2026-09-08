'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@acceso/ui';
import type { VehicleDto } from '@acceso/types';
import { useAdminOrganizationId } from '@/lib/admin-org-context';
import { usePaginatedList } from '@/lib/use-paginated-list';
import { createVehicle, listVehicles } from '@/lib/resources';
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

export default function VehiclesPage() {
  const organizationId = useAdminOrganizationId();
  const router = useRouter();
  const list = usePaginatedList<VehicleDto>(
    (params) => listVehicles(organizationId, params),
    organizationId,
  );
  const [createOpen, setCreateOpen] = useState(false);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-slate-900">{t.vehicles.title}</h1>
        <Button type="button" onClick={() => setCreateOpen(true)}>
          {t.vehicles.createButton}
        </Button>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <SearchInput value={list.search} onChange={list.setSearch} placeholder={t.common.search} />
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
          <EmptyState title={t.vehicles.emptyTitle} body={t.vehicles.emptyBody} />
        )}
        {!list.loading && !list.error && list.data && list.data.data.length > 0 && (
          <>
            <DataTable
              rows={list.data.data}
              rowKey={(vehicle) => vehicle.id}
              columns={[
                { key: 'plate', header: t.vehicles.plate, render: (vehicle) => vehicle.plate },
                {
                  key: 'description',
                  header: t.vehicles.description,
                  render: (vehicle) => vehicle.description ?? '—',
                },
                {
                  key: 'residentCount',
                  header: t.vehicles.residentCount,
                  render: (vehicle) => vehicle.residentCount,
                },
                {
                  key: 'visitorCount',
                  header: t.vehicles.visitorCount,
                  render: (vehicle) => vehicle.visitorCount,
                },
              ]}
              onRowClick={(vehicle) => router.push(`/admin/vehicles/${vehicle.id}`)}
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

      <CreateVehicleModal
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

function CreateVehicleModal({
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
  const [plate, setPlate] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await createVehicle(organizationId, { plate, description: description || undefined });
      setPlate('');
      setDescription('');
      onCreated();
    } catch (err) {
      setError(getErrorMessage(err, dictionary));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={t.vehicles.createTitle}>
      <form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-4">
        <FormField label={t.vehicles.plate} htmlFor="vehicle-plate">
          <input
            id="vehicle-plate"
            required
            value={plate}
            onChange={(event) => setPlate(event.target.value)}
            className={inputClassName}
          />
        </FormField>
        <FormField label={t.vehicles.descriptionOptional} htmlFor="vehicle-description">
          <input
            id="vehicle-description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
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
