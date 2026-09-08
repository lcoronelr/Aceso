'use client';

import { useRouter } from 'next/navigation';
import { StatusBadge } from '@acceso/ui';
import type { VisitorDto } from '@acceso/types';
import { useAdminOrganizationId } from '@/lib/admin-org-context';
import { usePaginatedList } from '@/lib/use-paginated-list';
import { listVisitors } from '@/lib/resources';
import { DataTable } from '@/components/DataTable';
import { Pagination } from '@/components/Pagination';
import { SearchInput } from '@/components/SearchInput';
import { inputClassName } from '@/components/FormField';
import { LoadingState, ErrorState, EmptyState } from '@/components/PageStates';
import { getDictionary } from '@/i18n/get-dictionary';

const dictionary = getDictionary();
const t = dictionary.admin;

function statusTone(status: VisitorDto['status']): 'authorized' | 'denied' | 'neutral' {
  if (status === 'BLOCKED') return 'denied';
  if (status === 'ARCHIVED') return 'neutral';
  return 'authorized';
}

function statusLabel(status: VisitorDto['status']): string {
  if (status === 'BLOCKED') return t.common.statusBlocked;
  if (status === 'ARCHIVED') return t.common.statusArchived;
  return t.common.statusActive;
}

export default function VisitorsPage() {
  const organizationId = useAdminOrganizationId();
  const router = useRouter();
  const list = usePaginatedList<VisitorDto>(
    (params) => listVisitors(organizationId, params),
    organizationId,
  );

  return (
    <div>
      <h1 className="text-2xl font-bold text-slate-900">{t.visitors.title}</h1>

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
          <option value="BLOCKED">{t.common.statusBlocked}</option>
          <option value="ARCHIVED">{t.common.statusArchived}</option>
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
          <EmptyState title={t.visitors.emptyTitle} body={t.visitors.emptyBody} />
        )}
        {!list.loading && !list.error && list.data && list.data.data.length > 0 && (
          <>
            <DataTable
              rows={list.data.data}
              rowKey={(visitor) => visitor.id}
              columns={[
                { key: 'fullName', header: t.visitors.name, render: (visitor) => visitor.fullName },
                {
                  key: 'phone',
                  header: t.visitors.phone,
                  render: (visitor) => visitor.phone ?? '—',
                },
                {
                  key: 'status',
                  header: t.common.status,
                  render: (visitor) => (
                    <StatusBadge
                      tone={statusTone(visitor.status)}
                      label={statusLabel(visitor.status)}
                    />
                  ),
                },
              ]}
              onRowClick={(visitor) => router.push(`/admin/visitors/${visitor.id}`)}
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
    </div>
  );
}
