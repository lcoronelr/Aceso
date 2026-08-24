'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Card } from '@acceso/ui';
import { useAuth } from '@/lib/auth-context';
import { getDictionary } from '@/i18n/get-dictionary';
import { getMyUnits, listInvitations } from '@/lib/resources';
import { usePolling } from '@/lib/use-polling';

const dictionary = getDictionary();

interface Counts {
  activeInvitations: number;
  units: number;
}

export default function ResidentHomePage() {
  const { user } = useAuth();
  const [counts, setCounts] = useState<Counts | null>(null);

  function load() {
    let cancelled = false;
    Promise.all([listInvitations({ limit: 1, status: 'PENDING_REGISTRATION' }), getMyUnits()]).then(
      ([invitations, units]) => {
        if (cancelled) return;
        setCounts({ activeInvitations: invitations.pagination.total, units: units.length });
      },
    );
    return () => {
      cancelled = true;
    };
  }

  useEffect(load, []);
  usePolling(load);

  return (
    <div>
      <h1 className="text-2xl font-bold text-slate-900">{dictionary.resident.home.title}</h1>
      <p className="mt-1 text-slate-600">
        {dictionary.resident.home.welcome}, {user?.fullName}
      </p>

      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Card as={Link} href="/resident/invitations">
          <p className="text-sm font-medium text-slate-500">
            {dictionary.resident.home.activeInvitationsCard}
          </p>
          <p className="mt-2 text-3xl font-bold text-slate-900">
            {counts?.activeInvitations ?? '—'}
          </p>
        </Card>
        <Card>
          <p className="text-sm font-medium text-slate-500">{dictionary.resident.home.unitsCard}</p>
          <p className="mt-2 text-3xl font-bold text-slate-900">{counts?.units ?? '—'}</p>
        </Card>
      </div>

      <Link
        href="/resident/invitations/new"
        className="mt-6 inline-flex items-center justify-center rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800"
      >
        {dictionary.resident.home.newInvitationButton}
      </Link>
    </div>
  );
}
