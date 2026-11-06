'use client';

import { useCallback } from 'react';
import { getPilotMetrics } from '@/lib/resources';
import { useLiveResource } from '@/lib/use-live-resource';
import { getDictionary } from '@/i18n/get-dictionary';

const t = getDictionary().platform.metrics;

/** Aggregate pilot measurements for one community (counts only). */
export function PilotMetricsCard({ organizationId }: { organizationId: string }) {
  const load = useCallback(() => getPilotMetrics(organizationId, 30), [organizationId]);
  const { data, error } = useLiveResource(load);
  if (error && !data) return <p className="mt-6 text-sm text-slate-500">{t.unavailable}</p>;
  if (!data) return null;

  const completion = data.invitations.created
    ? Math.round((data.invitations.registered / data.invitations.created) * 100)
    : null;
  const rows: [string, string | number][] = [
    [t.invitationsCreated, data.invitations.created],
    [t.completion, completion === null ? '—' : `${completion}%`],
    [
      t.medianToRegister,
      data.invitations.medianMinutesToRegister === null
        ? '—'
        : `${data.invitations.medianMinutesToRegister} min`,
    ],
    [t.expiredUnregistered, data.invitations.expiredUnregistered],
    [t.entries, data.entries.confirmed],
    [t.denied, data.entries.denied],
    [t.whatsappAccepted, data.notifications.whatsappAccepted],
    [t.whatsappFailed, data.notifications.whatsappFailed],
    [t.whatsappUnknown, data.notifications.whatsappUnknown],
    [t.whatsappCancelled, data.notifications.whatsappCancelled],
    [t.activationsPending, data.support.activationsPending],
    [t.activationEmailFailures, data.support.activationEmailFailures],
    [t.importRowErrors, data.support.importRowErrors],
  ];

  return (
    <section
      aria-labelledby="pilot-metrics-title"
      className="mt-6 rounded-card border border-slate-200 bg-white p-5"
    >
      <h2 id="pilot-metrics-title" className="font-semibold text-slate-900">
        {t.title}
      </h2>
      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3 lg:grid-cols-4">
        {rows.map(([label, value]) => (
          <div key={label} className="rounded-control bg-slate-50 p-3">
            <dt className="text-xs text-slate-500">{label}</dt>
            <dd className="mt-1 text-lg font-semibold text-slate-900">{value}</dd>
          </div>
        ))}
      </dl>
      {Object.keys(data.entries.deniedByReason).length > 0 && (
        <p className="mt-3 text-xs text-slate-500">
          {t.deniedByReason}{' '}
          {Object.entries(data.entries.deniedByReason)
            .map(([reason, count]) => `${reason}: ${count}`)
            .join(' · ')}
        </p>
      )}
    </section>
  );
}
