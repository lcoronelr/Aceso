'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';
import { useAdminOrganizationId } from '@/lib/admin-org-context';
import { getDictionary } from '@/i18n/get-dictionary';
import { listGates, listGuards, listResidents, listUnits } from '@/lib/resources';

const dictionary = getDictionary();

interface Counts {
  units: number;
  residents: number;
  gates: number;
  guards: number;
}

export default function AdminDashboardPage() {
  const { user } = useAuth();
  const organizationId = useAdminOrganizationId();
  const [counts, setCounts] = useState<Counts | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      listUnits(organizationId, { limit: 1 }),
      listResidents(organizationId, { limit: 1 }),
      listGates(organizationId, { limit: 1 }),
      listGuards(organizationId, { limit: 1 }),
    ]).then(([units, residents, gates, guards]) => {
      if (cancelled) return;
      setCounts({
        units: units.pagination.total,
        residents: residents.pagination.total,
        gates: gates.pagination.total,
        guards: guards.pagination.total,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [organizationId]);

  const cards = [
    { href: '/admin/units', label: dictionary.admin.dashboard.unitsCard, value: counts?.units },
    {
      href: '/admin/residents',
      label: dictionary.admin.dashboard.residentsCard,
      value: counts?.residents,
    },
    { href: '/admin/gates', label: dictionary.admin.dashboard.gatesCard, value: counts?.gates },
    { href: '/admin/guards', label: dictionary.admin.dashboard.guardsCard, value: counts?.guards },
  ];

  return (
    <div>
      <h1 className="text-2xl font-bold text-slate-900">{dictionary.admin.dashboard.title}</h1>
      <p className="mt-1 text-slate-600">
        {dictionary.admin.dashboard.welcome}, {user?.fullName}
      </p>

      <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {cards.map((card) => (
          <Link
            key={card.href}
            href={card.href}
            className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm transition hover:border-slate-300"
          >
            <p className="text-sm font-medium text-slate-500">{card.label}</p>
            <p className="mt-2 text-3xl font-bold text-slate-900">{card.value ?? '—'}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
