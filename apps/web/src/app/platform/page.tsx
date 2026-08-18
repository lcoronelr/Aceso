'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { PlatformOrganizationSummaryDto } from '@acceso/types';
import { listPlatformOrganizations } from '@/lib/resources';
import { usePolling } from '@/lib/use-polling';
import { DataTable } from '@/components/DataTable';
import { LoadingState, ErrorState, EmptyState } from '@/components/PageStates';
import { getDictionary } from '@/i18n/get-dictionary';

const dictionary = getDictionary();
const t = dictionary.platform;

export default function PlatformBoardPage() {
  const router = useRouter();
  const [organizations, setOrganizations] = useState<PlatformOrganizationSummaryDto[] | null>(null);
  const [error, setError] = useState(false);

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
      <h1 className="text-2xl font-bold text-slate-900">{t.board.title}</h1>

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
    </div>
  );
}
