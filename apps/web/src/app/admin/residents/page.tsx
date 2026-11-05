'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button, StatusBadge } from '@acceso/ui';
import type { ActivationInfoDto, ResidentMembershipDto, UnitDto } from '@acceso/types';
import { useAdminOrganizationId } from '@/lib/admin-org-context';
import { usePaginatedList } from '@/lib/use-paginated-list';
import { listResidents, listUnits, provisionResident } from '@/lib/resources';
import { getErrorMessage } from '@/lib/error-messages';
import { DataTable } from '@/components/DataTable';
import { Pagination } from '@/components/Pagination';
import { SearchInput } from '@/components/SearchInput';
import { ActivationDelivery } from '@/components/ActivationDelivery';
import { Modal } from '@/components/Modal';
import { FormField, inputClassName } from '@/components/FormField';
import { LoadingState, ErrorState, EmptyState } from '@/components/PageStates';
import { getDictionary } from '@/i18n/get-dictionary';

const dictionary = getDictionary();
const t = dictionary.admin;

const RELATIONSHIP_TYPES = ['OWNER', 'TENANT', 'FAMILY_MEMBER', 'AUTHORIZED_OCCUPANT', 'OTHER'];

export default function ResidentsPage() {
  const organizationId = useAdminOrganizationId();
  const router = useRouter();
  const list = usePaginatedList<ResidentMembershipDto>(
    (params) => listResidents(organizationId, params),
    organizationId,
  );
  const [addOpen, setAddOpen] = useState(false);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-slate-900">{t.residents.title}</h1>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/admin/residents/import"
            className="inline-flex min-h-11 items-center justify-center rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50"
          >
            {t.import.openButton}
          </Link>
          <Button type="button" onClick={() => setAddOpen(true)}>
            {t.residents.addButton}
          </Button>
        </div>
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
          <EmptyState title={t.residents.emptyTitle} body={t.residents.emptyBody} />
        )}
        {!list.loading && !list.error && list.data && list.data.data.length > 0 && (
          <>
            <DataTable
              rows={list.data.data}
              rowKey={(resident) => resident.membershipId}
              columns={[
                { key: 'name', header: t.residents.name, render: (resident) => resident.fullName },
                { key: 'email', header: t.residents.email, render: (resident) => resident.email },
                {
                  key: 'units',
                  header: t.residents.units,
                  render: (resident) =>
                    resident.units.map((unit) => unit.displayName).join(', ') || '—',
                },
                {
                  key: 'status',
                  header: t.common.status,
                  render: (resident) => (
                    <StatusBadge
                      tone={resident.status === 'ACTIVE' ? 'authorized' : 'denied'}
                      label={
                        resident.status === 'ACTIVE'
                          ? t.common.statusActive
                          : t.common.statusDisabled
                      }
                    />
                  ),
                },
              ]}
              onRowClick={(resident) => router.push(`/admin/residents/${resident.membershipId}`)}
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

      <AddResidentModal
        open={addOpen}
        organizationId={organizationId}
        onClose={() => setAddOpen(false)}
        onCreated={() => list.reload()}
      />
    </div>
  );
}

function AddResidentModal({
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
  const [unitId, setUnitId] = useState('');
  const [relationshipType, setRelationshipType] = useState('OWNER');
  const [units, setUnits] = useState<UnitDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<ActivationInfoDto | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    listUnits(organizationId, { limit: 100, status: 'ACTIVE' })
      .then((res) => {
        if (!cancelled) setUnits(res.data);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(getErrorMessage(err, dictionary));
      });
    return () => {
      cancelled = true;
    };
  }, [open, organizationId]);

  function reset() {
    setEmail('');
    setFullName('');
    setUnitId('');
    setRelationshipType('OWNER');
    setResult(null);
    setError(null);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      const response = await provisionResident(organizationId, {
        email,
        fullName,
        unitId: unitId || undefined,
        relationshipType: unitId ? relationshipType : undefined,
      });
      setResult(response.activation);
      onCreated();
    } catch (err) {
      setError(getErrorMessage(err, dictionary));
    } finally {
      setSubmitting(false);
    }
  }

  function handleClose() {
    if (submitting) return;
    reset();
    onClose();
  }

  return (
    <Modal open={open} onClose={handleClose} title={t.residents.addTitle}>
      {result ? (
        <div className="flex flex-col gap-4">
          {!result.required ? (
            <p className="text-sm text-slate-700">{t.residents.alreadyActiveUser}</p>
          ) : (
            <div>
              <p className="text-sm text-slate-700">{t.residents.activationCreated}</p>
              <ActivationDelivery activation={result} />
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
          <FormField label={t.residents.fullName} htmlFor="resident-name">
            <input
              id="resident-name"
              required
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              className={inputClassName}
            />
          </FormField>
          <FormField label={t.residents.email} htmlFor="resident-email">
            <input
              id="resident-email"
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className={inputClassName}
            />
          </FormField>
          <FormField label={t.residents.assignUnitOptional} htmlFor="resident-unit">
            <select
              id="resident-unit"
              value={unitId}
              onChange={(event) => setUnitId(event.target.value)}
              className={inputClassName}
            >
              <option value="">—</option>
              {units.map((unit) => (
                <option key={unit.id} value={unit.id}>
                  {unit.displayName}
                </option>
              ))}
            </select>
          </FormField>
          {unitId && (
            <FormField label={t.units.relationshipType} htmlFor="resident-relationship">
              <select
                id="resident-relationship"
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
          )}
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
