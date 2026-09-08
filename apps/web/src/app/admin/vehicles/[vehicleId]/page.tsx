'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import type { VehicleDetailDto } from '@acceso/types';
import { useAdminOrganizationId } from '@/lib/admin-org-context';
import { getVehicle } from '@/lib/resources';
import { LoadingState, ErrorState } from '@/components/PageStates';
import { getDictionary } from '@/i18n/get-dictionary';

const dictionary = getDictionary();
const t = dictionary.admin;

export default function VehicleDetailPage() {
  const organizationId = useAdminOrganizationId();
  const params = useParams<{ vehicleId: string }>();
  const [vehicle, setVehicle] = useState<VehicleDetailDto | null>(null);
  const [error, setError] = useState(false);

  async function load() {
    setError(false);
    try {
      setVehicle(await getVehicle(organizationId, params.vehicleId));
    } catch {
      setError(true);
    }
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.vehicleId]);

  if (error) {
    return (
      <ErrorState
        title={t.common.errorTitle}
        retryLabel={t.common.errorRetry}
        onRetry={() => void load()}
      />
    );
  }
  if (!vehicle) {
    return <LoadingState label={t.common.loading} />;
  }

  return (
    <div>
      <Link
        href="/admin/vehicles"
        className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700 hover:underline"
      >
        <ArrowLeft size={16} /> {t.vehicles.backToList}
      </Link>

      <h1 className="mt-2 text-2xl font-bold text-slate-900">{vehicle.plate}</h1>
      {vehicle.description && <p className="text-sm text-slate-500">{vehicle.description}</p>}

      <h2 className="mt-6 text-lg font-semibold text-slate-900">{t.vehicles.residentsTitle}</h2>
      {vehicle.residents.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">{t.vehicles.noResidents}</p>
      ) : (
        <ul className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
          {vehicle.residents.map((resident) => (
            <li key={resident.userId} className="px-4 py-3">
              <p className="text-sm font-medium text-slate-900">{resident.fullName}</p>
              <p className="text-xs text-slate-500">{resident.email}</p>
            </li>
          ))}
        </ul>
      )}

      <h2 className="mt-6 text-lg font-semibold text-slate-900">{t.vehicles.visitorsTitle}</h2>
      {vehicle.visitors.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">{t.vehicles.noVisitors}</p>
      ) : (
        <ul className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
          {vehicle.visitors.map((visitor) => (
            <li key={visitor.visitorId} className="px-4 py-3">
              <p className="text-sm font-medium text-slate-900">{visitor.fullName}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
