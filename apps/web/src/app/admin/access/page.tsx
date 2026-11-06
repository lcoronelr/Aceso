'use client';

import { useEffect, useState } from 'react';
import type {
  AccessEventDto,
  AccessEventType,
  CurrentVisitorDto,
  GateDto,
  InvitationType,
  UnitDto,
} from '@acceso/types';
import { useAdminOrganizationId } from '@/lib/admin-org-context';
import { getCurrentVisitors, listAccessEvents, listGates, listUnits } from '@/lib/resources';
import { formatInTimeZone } from '@/lib/timezone';
import { usePolling } from '@/lib/use-polling';
import { DataTable } from '@/components/DataTable';
import { Pagination } from '@/components/Pagination';
import { SearchInput } from '@/components/SearchInput';
import { inputClassName } from '@/components/FormField';
import { LoadingState, ErrorState, EmptyState } from '@/components/PageStates';
import { getDictionary } from '@/i18n/get-dictionary';

const dictionary = getDictionary();
const t = dictionary.admin;
const ta = t.access;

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

export default function AdminAccessLogPage() {
  const organizationId = useAdminOrganizationId();

  const [gates, setGates] = useState<GateDto[]>([]);
  const [units, setUnits] = useState<UnitDto[]>([]);
  const [currentVisitors, setCurrentVisitors] = useState<CurrentVisitorDto[] | null>(null);

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [gateId, setGateId] = useState('');
  const [unitId, setUnitId] = useState('');
  const [eventType, setEventType] = useState('');
  const [data, setData] = useState<{
    data: AccessEventDto[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  function loadCurrentVisitors() {
    getCurrentVisitors(organizationId)
      .then(setCurrentVisitors)
      .catch(() => setCurrentVisitors([]));
  }

  useEffect(() => {
    void listGates(organizationId, { limit: 100 }).then((result) => setGates(result.data));
    void listUnits(organizationId, { limit: 100 }).then((result) => setUnits(result.data));
    loadCurrentVisitors();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organizationId]);
  // "Entradas de hoy" is the one panel on this page worth polling — the
  // filtered/paginated table below it is left alone so an admin mid-review
  // never has their scroll position or page yanked out from under them.
  usePolling(loadCurrentVisitors);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPage(1);
  }, [search, gateId, unitId, eventType]);

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setError(false);
    listAccessEvents(organizationId, {
      page,
      search: search || undefined,
      gateId: gateId || undefined,
      unitId: unitId || undefined,
      eventType: eventType || undefined,
    })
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
  }, [organizationId, page, search, gateId, unitId, eventType]);

  return (
    <div>
      <h1 className="text-2xl font-bold text-slate-900">{ta.title}</h1>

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

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <SearchInput value={search} onChange={setSearch} placeholder={t.common.search} />
        <select
          value={gateId}
          onChange={(event) => setGateId(event.target.value)}
          aria-label={ta.filterGate}
          className={inputClassName}
        >
          <option value="">{ta.allGates}</option>
          {gates.map((gate) => (
            <option key={gate.id} value={gate.id}>
              {gate.name}
            </option>
          ))}
        </select>
        <select
          value={unitId}
          onChange={(event) => setUnitId(event.target.value)}
          aria-label={ta.filterUnit}
          className={inputClassName}
        >
          <option value="">{ta.allUnits}</option>
          {units.map((unit) => (
            <option key={unit.id} value={unit.id}>
              {unit.displayName}
            </option>
          ))}
        </select>
        <select
          value={eventType}
          onChange={(event) => setEventType(event.target.value)}
          aria-label={ta.filterEventType}
          className={inputClassName}
        >
          <option value="">{ta.eventTypeAll}</option>
          <option value="ENTRY">{ta.eventTypeEntry}</option>
          <option value="EXIT">{ta.eventTypeExit}</option>
          <option value="DENIED">{ta.eventTypeDenied}</option>
        </select>
      </div>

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
          <EmptyState title={t.common.noResults} body="" />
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
                  render: (row) =>
                    row.entryMethod === 'MANUAL_LOOKUP'
                      ? `${eventTypeLabel(row.eventType)} · ${ta.manualLookup}`
                      : eventTypeLabel(row.eventType),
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
