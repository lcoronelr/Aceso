'use client';

import { useEffect, useState } from 'react';
import type { AuditEventDto } from '@acceso/types';
import { useAdminOrganizationId } from '@/lib/admin-org-context';
import { getDictionary } from '@/i18n/get-dictionary';
import { listAuditEvents } from '@/lib/resources';
import { DataTable } from '@/components/DataTable';
import { Pagination } from '@/components/Pagination';
import { LoadingState, ErrorState, EmptyState } from '@/components/PageStates';

const dictionary = getDictionary();
const t = dictionary.admin.audit;
const tc = dictionary.admin.common;

/**
 * Timestamps render in the browser's local timezone since AuditEventDto
 * doesn't carry an organizationTimezone — audit rows are an operational
 * trail read by an admin at their own desk, not a visitor-facing
 * schedule, so browser-local time is the more useful default here.
 */
function formatLocal(iso: string): string {
  return new Date(iso).toLocaleString();
}

export default function AdminAuditPage() {
  const organizationId = useAdminOrganizationId();
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{
    data: AuditEventDto[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setError(false);
    listAuditEvents(organizationId, { page })
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [organizationId, page]);

  return (
    <div>
      <h1 className="text-2xl font-bold text-slate-900">{t.title}</h1>

      <div className="mt-4">
        {loading && <LoadingState label={tc.loading} />}
        {!loading && error && (
          <ErrorState
            title={tc.errorTitle}
            retryLabel={tc.errorRetry}
            onRetry={() => setPage(page)}
          />
        )}
        {!loading && !error && data && data.data.length === 0 && (
          <EmptyState title={tc.noResults} body="" />
        )}
        {!loading && !error && data && data.data.length > 0 && (
          <>
            <DataTable
              rows={data.data}
              rowKey={(row) => row.id}
              columns={[
                {
                  key: 'createdAt',
                  header: t.timestamp,
                  render: (row) => formatLocal(row.createdAt),
                },
                {
                  key: 'actor',
                  header: t.actor,
                  render: (row) => row.actorName ?? t.actorSystem,
                },
                { key: 'action', header: t.action, render: (row) => row.action },
                {
                  key: 'target',
                  header: t.target,
                  render: (row) => (row.targetType ? `${row.targetType}` : '—'),
                },
              ]}
            />
            <Pagination
              pagination={data.pagination}
              onPageChange={setPage}
              pageLabel={tc.page}
              ofLabel={tc.of}
              previousLabel={tc.previous}
              nextLabel={tc.next}
            />
          </>
        )}
      </div>
    </div>
  );
}
