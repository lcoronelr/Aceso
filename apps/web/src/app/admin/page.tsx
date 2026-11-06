'use client';

import { useCallback } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Users, Shield, History, ArrowDownToLine, CircleAlert } from 'lucide-react';
import { Card, StatusBadge } from '@acceso/ui';
import { useAdminOrganizationId } from '@/lib/admin-org-context';
import { getDictionary } from '@/i18n/get-dictionary';
import { getAdminDashboardSummary, listAccessEvents } from '@/lib/resources';
import { useLiveResource } from '@/lib/use-live-resource';
import { formatInTimeZone } from '@/lib/timezone';
import { RefreshStatus } from '@/components/RefreshStatus';
import { LoadingState, ErrorState } from '@/components/PageStates';
import { SetupChecklist } from '@/components/SetupChecklist';

const dictionary = getDictionary();
const t = dictionary.experience;
const dashboard = dictionary.admin.dashboard;

export default function AdminDashboardPage() {
  const organizationId = useAdminOrganizationId();
  const load = useCallback(async () => {
    const [summary, events] = await Promise.all([
      getAdminDashboardSummary(organizationId),
      listAccessEvents(organizationId, { limit: 6 }),
    ]);
    return { summary, events };
  }, [organizationId]);
  const resource = useLiveResource(load);
  const { data } = resource;
  const summary = data?.summary;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight text-slate-900">{dashboard.title}</h1>
        <p className="mt-2 text-sm leading-6 text-slate-500">{t.adminDescription}</p>
      </div>
      <RefreshStatus {...resource} onRefresh={resource.refresh} />
      {!data && resource.error && (
        <ErrorState
          title={dictionary.admin.common.errorTitle}
          retryLabel={t.retry}
          onRetry={resource.refresh}
        />
      )}
      {!data && !resource.error && <LoadingState label={dictionary.admin.common.loading} />}
      {data && summary && (
        <>
          {summary.setup && <SetupChecklist setup={summary.setup} />}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Card as={Link} href="/admin/access">
              <ArrowDownToLine size={21} aria-hidden="true" className="text-emerald-600" />
              <p className="mt-4 text-3xl font-semibold">{summary.entriesToday}</p>
              <p className="mt-1 text-xs text-slate-500">{dashboard.entriesTodayCard}</p>
            </Card>
            <Card as={Link} href="/admin/access">
              <CircleAlert
                size={21}
                aria-hidden="true"
                className={summary.deniedEntriesToday ? 'text-danger-600' : 'text-slate-400'}
              />
              <p className="mt-4 text-3xl font-semibold">{summary.deniedEntriesToday}</p>
              <p className="mt-1 text-xs text-slate-500">{dashboard.deniedEntriesTodayCard}</p>
            </Card>
            <Card>
              <p className="text-xs font-medium text-slate-500">
                {dashboard.activeInvitationsCard}
              </p>
              <p className="mt-4 text-3xl font-semibold">{summary.activeInvitations}</p>
            </Card>
            <Card as={Link} href="/admin/visitors">
              <p className="text-xs font-medium text-slate-500">
                {dashboard.visitorsCurrentlyInsideCard}
              </p>
              <p className="mt-4 text-3xl font-semibold">{summary.visitorsCurrentlyInside}</p>
            </Card>
          </div>
          {(summary.units === 0 ||
            summary.gates === 0 ||
            summary.guards === 0 ||
            summary.residents === 0) && (
            <div className="rounded-card border border-emerald-200 bg-emerald-50 p-5">
              <h2 className="font-semibold text-emerald-900">{t.setup}</h2>
              <p className="mt-1 text-sm leading-6 text-emerald-800">{t.setupBody}</p>
            </div>
          )}
          {summary.deniedEntriesToday > 0 && (
            <Link
              href="/admin/access"
              className="text-warning-800 flex items-start gap-3 rounded-card border border-warning-200 bg-warning-50 p-4 text-sm"
            >
              <CircleAlert size={19} className="shrink-0" aria-hidden="true" />
              {t.denials}
              <ArrowUpRight size={18} className="ml-auto shrink-0" aria-hidden="true" />
            </Link>
          )}
          <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
            <section className="overflow-hidden rounded-card border border-slate-200 bg-white">
              <div className="flex items-center justify-between gap-3 border-b border-slate-100 p-5">
                <h2 className="font-semibold">{t.recentAccess}</h2>
                <Link
                  href="/admin/access"
                  className="inline-flex min-h-11 items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-900"
                >
                  {t.viewAll}
                  <ArrowUpRight size={15} aria-hidden="true" />
                </Link>
              </div>
              {data.events.data.length ? (
                <ul className="divide-y divide-slate-100">
                  {data.events.data.map((event) => (
                    <li
                      key={event.id}
                      className="flex flex-wrap items-center justify-between gap-3 p-5"
                    >
                      <div>
                        <p className="text-sm font-semibold">{event.visitorName}</p>
                        <p className="mt-1 text-xs text-slate-500">
                          {event.unitLabel} · {event.gateName}
                        </p>
                        <p className="mt-1 text-xs text-slate-400">
                          {formatInTimeZone(event.occurredAt, event.organizationTimezone)}
                        </p>
                      </div>
                      <StatusBadge
                        tone={event.eventType === 'DENIED' ? 'denied' : 'neutral'}
                        label={
                          event.eventType === 'DENIED'
                            ? dictionary.admin.access.eventTypeDenied
                            : event.eventType.includes('EXIT')
                              ? dictionary.admin.access.eventTypeExit
                              : dictionary.admin.access.eventTypeEntry
                        }
                      />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="p-8 text-center text-sm text-slate-500">{t.noAccess}</p>
              )}
            </section>
            <div className="space-y-6">
              <section className="rounded-card border border-slate-200 bg-white p-5">
                <h2 className="mb-3 font-semibold">{t.quickActions}</h2>
                {[
                  { href: '/admin/residents', label: dictionary.admin.nav.residents, icon: Users },
                  { href: '/admin/guards', label: t.manageGuards, icon: Shield },
                  { href: '/admin/access', label: t.reviewAccess, icon: History },
                ].map(({ href, label, icon: Icon }) => (
                  <Link
                    key={href}
                    href={href}
                    className="flex min-h-12 items-center gap-3 rounded-control px-3 py-3 text-sm text-slate-600 hover:bg-slate-50"
                  >
                    <Icon size={18} aria-hidden="true" />
                    {label}
                    <ArrowUpRight size={16} className="ml-auto text-slate-400" aria-hidden="true" />
                  </Link>
                ))}
              </section>
              <section className="rounded-card border border-slate-200 bg-white p-5">
                <h2 className="mb-3 font-semibold">{t.communityOverview}</h2>
                <dl className="divide-y divide-slate-100">
                  {[
                    { href: '/admin/units', label: dashboard.unitsCard, value: summary.units },
                    {
                      href: '/admin/residents',
                      label: dashboard.residentsCard,
                      value: summary.residents,
                    },
                    { href: '/admin/gates', label: dashboard.gatesCard, value: summary.gates },
                    { href: '/admin/guards', label: dashboard.guardsCard, value: summary.guards },
                  ].map((item) => (
                    <div key={item.href} className="flex items-center justify-between py-3 text-sm">
                      <dt>
                        <Link
                          href={item.href}
                          className="text-slate-500 hover:text-slate-900 hover:underline"
                        >
                          {item.label}
                        </Link>
                      </dt>
                      <dd className="font-semibold">{item.value}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
