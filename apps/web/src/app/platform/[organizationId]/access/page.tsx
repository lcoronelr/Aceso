'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import type {
  AccessEventDto,
  AccessEventType,
  CurrentVisitorDto,
  InvitationType,
} from '@acceso/types';
import { Button } from '@acceso/ui';
import {
  getPlatformOrganizationCurrentVisitors,
  listPlatformOrganizationAccess,
} from '@/lib/resources';
import { usePolling } from '@/lib/use-polling';
import { formatInTimeZone } from '@/lib/timezone';
import { DataTable } from '@/components/DataTable';
import { Pagination } from '@/components/Pagination';
import { LoadingState, ErrorState, EmptyState } from '@/components/PageStates';
import { getDictionary } from '@/i18n/get-dictionary';

const dictionary = getDictionary();
const t = dictionary.platform;
const ta = dictionary.admin.access;

function passTypeLabel(type: InvitationType): string {
  return type === 'SINGLE_USE'
    ? dictionary.resident.newInvitation.typeSingleUse
    : dictionary.resident.newInvitation.typeDayPass;
}

function eventTypeLabel(eventType: AccessEventType): string {
  switch (eventType) {
    case 'ENTRY':
    case 'MANUAL_ENTRY':
      return ta.eventTypeEntry;
    case 'EXIT':
    case 'MANUAL_EXIT':
      return ta.eventTypeExit;
    case 'DENIED':
      return ta.eventTypeDenied;
  }
}

export default function PlatformOrganizationAccessPage() {
  const params = useParams<{ organizationId: string }>();
  const router = useRouter();

  const [currentVisitors, setCurrentVisitors] = useState<CurrentVisitorDto[] | null>(null);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{
    data: AccessEventDto[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  function loadCurrentVisitors() {
    getPlatformOrganizationCurrentVisitors(params.organizationId)
      .then(setCurrentVisitors)
      .catch(() => setCurrentVisitors([]));
  }

  useEffect(() => {
    loadCurrentVisitors();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.organizationId]);
  usePolling(loadCurrentVisitors);

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setError(false);
    listPlatformOrganizationAccess(params.organizationId, { page })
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
  }, [params.organizationId, page]);

  return (
    <div>
      <Button
        type="button"
        variant="secondary"
        onClick={() => router.push(`/platform/${params.organizationId}`)}
      >
        {t.orgAccess.backButton}
      </Button>

      <h1 className="mt-4 text-2xl font-bold text-slate-900">{ta.title}</h1>

      <section className="mt-4 rounded-lg border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-slate-700">{ta.currentVisitorsTitle}</h2>
        {currentVisitors === null && <LoadingState label={t.common.loading} />}
        {currentVisitors !== null && currentVisitors.length === 0 && (
          <p className="mt-2 text-sm text-slate-500">{ta.currentVisitorsEmpty}</p>
        )}
        {currentVisitors !== null && currentVisitors.length > 0 && (
          <ul className="mt-2 flex flex-col gap-1 text-sm">
            {currentVisitors.map((visitor) => (
              <li
                key={`${visitor.visitorId}-${visitor.enteredAt}`}
                className="flex flex-wrap justify-between gap-x-2"
              >
                <span className="font-medium text-slate-900">{visitor.visitorName}</span>
                <span className="text-slate-500">
                  {visitor.unitLabel} · {visitor.gateName} · {passTypeLabel(visitor.passType)}
                  {visitor.vehiclePlate ? ` · ${visitor.vehiclePlate}` : ''} · {ta.enteredAt}{' '}
                  {formatInTimeZone(visitor.enteredAt, visitor.organizationTimezone)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="mt-4">
        {loading && <LoadingState label={t.common.loading} />}
        {!loading && error && (
          <ErrorState
            title={t.common.errorTitle}
            retryLabel={t.common.errorRetry}
            onRetry={() => setPage((p) => p)}
          />
        )}
        {!loading && !error && data && data.data.length === 0 && (
          <EmptyState title={dictionary.admin.common.noResults} body="" />
        )}
        {!loading && !error && data && data.data.length > 0 && (
          <>
            <DataTable
              rows={data.data}
              rowKey={(row) => row.id}
              columns={[
                {
                  key: 'occurredAt',
                  header: ta.timestamp,
                  render: (row) => formatInTimeZone(row.occurredAt, row.organizationTimezone),
                },
                {
                  key: 'eventType',
                  header: ta.eventType,
                  render: (row) => eventTypeLabel(row.eventType),
                },
                { key: 'visitorName', header: ta.visitor, render: (row) => row.visitorName },
                { key: 'unitLabel', header: ta.unit, render: (row) => row.unitLabel },
                { key: 'gateName', header: ta.gate, render: (row) => row.gateName },
                { key: 'guardName', header: ta.guard, render: (row) => row.guardName ?? '—' },
              ]}
            />
            <Pagination
              pagination={data.pagination}
              onPageChange={setPage}
              pageLabel={dictionary.admin.common.page}
              ofLabel={dictionary.admin.common.of}
              previousLabel={dictionary.admin.common.previous}
              nextLabel={dictionary.admin.common.next}
            />
          </>
        )}
      </div>
    </div>
  );
}
