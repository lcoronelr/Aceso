'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type { AdminDashboardSummaryDto } from '@acceso/types';
import { useAuth } from '@/lib/auth-context';
import { useAdminOrganizationId } from '@/lib/admin-org-context';
import { getDictionary } from '@/i18n/get-dictionary';
import { getAdminDashboardSummary } from '@/lib/resources';
import { usePolling } from '@/lib/use-polling';
import { LoadingState, ErrorState } from '@/components/PageStates';

const dictionary = getDictionary();

export default function AdminDashboardPage() {
  const { user } = useAuth();
  const organizationId = useAdminOrganizationId();
  const [summary, setSummary] = useState<AdminDashboardSummaryDto | null>(null);
  const [error, setError] = useState(false);

  const load = useCallback(() => {
    setError(false);
    setSummary(null);
    getAdminDashboardSummary(organizationId)
      .then(setSummary)
      .catch(() => setError(true));
  }, [organizationId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);
  usePolling(load);

  const cards = [
    { href: '/admin/units', label: dictionary.admin.dashboard.unitsCard, value: summary?.units },
    {
      href: '/admin/residents',
      label: dictionary.admin.dashboard.residentsCard,
      value: summary?.residents,
    },
    { href: '/admin/gates', label: dictionary.admin.dashboard.gatesCard, value: summary?.gates },
    { href: '/admin/guards', label: dictionary.admin.dashboard.guardsCard, value: summary?.guards },
    {
      href: '/resident/invitations',
      label: dictionary.admin.dashboard.activeInvitationsCard,
      value: summary?.activeInvitations,
    },
    {
      href: '/admin/access',
      label: dictionary.admin.dashboard.visitorsCurrentlyInsideCard,
      value: summary?.visitorsCurrentlyInside,
    },
    {
      href: '/admin/access',
      label: dictionary.admin.dashboard.entriesTodayCard,
      value: summary?.entriesToday,
    },
    {
      href: '/admin/access',
      label: dictionary.admin.dashboard.deniedEntriesTodayCard,
      value: summary?.deniedEntriesToday,
    },
  ];

  return (
    <div>
      <h1 className="text-2xl font-bold text-slate-900">{dictionary.admin.dashboard.title}</h1>
      <p className="mt-1 text-slate-600">
        {dictionary.admin.dashboard.welcome}, {user?.fullName}
      </p>

      {error && (
        <ErrorState
          title={dictionary.admin.common.errorTitle}
          retryLabel={dictionary.admin.common.errorRetry}
          onRetry={load}
        />
      )}
      {!error && !summary && <LoadingState label={dictionary.admin.common.loading} />}

      {!error && summary && (
        <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
          {cards.map((card, index) => (
            <Link
              key={`${card.href}-${index}`}
              href={card.href}
              className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm transition hover:border-slate-300"
            >
              <p className="text-sm font-medium text-slate-500">{card.label}</p>
              <p className="mt-2 text-3xl font-bold text-slate-900">{card.value ?? '—'}</p>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
