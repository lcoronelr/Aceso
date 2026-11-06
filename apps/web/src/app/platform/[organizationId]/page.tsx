'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import type { AdminDashboardSummaryDto } from '@acceso/types';
import { AdministratorInvitations } from '@/components/AdministratorInvitations';
import { PilotMetricsCard } from '@/components/PilotMetricsCard';
import { Button, Card } from '@acceso/ui';
import { getPlatformOrganizationDashboard } from '@/lib/resources';
import { usePolling } from '@/lib/use-polling';
import { LoadingState, ErrorState } from '@/components/PageStates';
import { getDictionary } from '@/i18n/get-dictionary';

const dictionary = getDictionary();
const t = dictionary.platform;
const ta = dictionary.admin.dashboard;

export default function PlatformOrganizationDashboardPage() {
  const params = useParams<{ organizationId: string }>();
  const router = useRouter();
  const [summary, setSummary] = useState<AdminDashboardSummaryDto | null>(null);
  const [error, setError] = useState(false);

  const load = useCallback(() => {
    setError(false);
    getPlatformOrganizationDashboard(params.organizationId)
      .then(setSummary)
      .catch(() => setError(true));
  }, [params.organizationId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);
  usePolling(load);

  const cards = [
    { label: ta.unitsCard, value: summary?.units },
    { label: ta.residentsCard, value: summary?.residents },
    { label: ta.gatesCard, value: summary?.gates },
    { label: ta.guardsCard, value: summary?.guards },
    { label: ta.activeInvitationsCard, value: summary?.activeInvitations },
    { label: ta.visitorsCurrentlyInsideCard, value: summary?.visitorsCurrentlyInside },
    { label: ta.entriesTodayCard, value: summary?.entriesToday },
    { label: ta.deniedEntriesTodayCard, value: summary?.deniedEntriesToday },
  ];

  return (
    <div>
      <Button type="button" variant="secondary" onClick={() => router.push('/platform')}>
        {t.orgDashboard.backButton}
      </Button>

      <h1 className="mt-4 text-2xl font-bold text-slate-900">{ta.title}</h1>

      {error && (
        <ErrorState title={t.common.errorTitle} retryLabel={t.common.errorRetry} onRetry={load} />
      )}
      {!error && !summary && <LoadingState label={t.common.loading} />}

      <AdministratorInvitations
        key={params.organizationId}
        organizationId={params.organizationId}
      />

      {!error && summary && (
        <>
          <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
            {cards.map((card, index) => (
              <Card key={`${card.label}-${index}`}>
                <p className="text-sm font-medium text-slate-500">{card.label}</p>
                <p className="mt-2 text-3xl font-bold text-slate-900">{card.value ?? '—'}</p>
              </Card>
            ))}
          </div>

          <PilotMetricsCard organizationId={params.organizationId} />

          <Link
            href={`/platform/${params.organizationId}/access`}
            className="mt-6 inline-block text-sm font-medium text-slate-900 underline underline-offset-2"
          >
            {t.orgDashboard.accessLogLink}
          </Link>
        </>
      )}
    </div>
  );
}
