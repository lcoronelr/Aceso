'use client';

import Link from 'next/link';
import { ArrowUpRight, Bell, House, Plus, Ticket } from 'lucide-react';
import { StatusBadge } from '@acceso/ui';
import type { InvitationDto } from '@acceso/types';
import { useAuth } from '@/lib/auth-context';
import { getDictionary } from '@/i18n/get-dictionary';
import { getMyUnits, listInvitations, listNotifications } from '@/lib/resources';
import { useLiveResource } from '@/lib/use-live-resource';
import { renderNotificationMessage } from '@/lib/notification-message';
import { formatInTimeZone } from '@/lib/timezone';
import { RefreshStatus } from '@/components/RefreshStatus';
import { LatestAttempt } from '@/components/LatestAttempt';
import { LoadingState, ErrorState } from '@/components/PageStates';

const dictionary = getDictionary();
const t = dictionary.experience;

const INACTIVE = new Set(['EXPIRED', 'REVOKED', 'USED']);

/** Still usable: not expired/revoked, and its pass (if any) not used up or revoked. */
function isActive(invitation: InvitationDto): boolean {
  return !INACTIVE.has(invitation.status) && !INACTIVE.has(invitation.accessPass?.status ?? '');
}

async function loadHome() {
  const [invitations, units, arrivals] = await Promise.all([
    // Newest first; enough to find the handful still active.
    listInvitations({ limit: 20 }),
    getMyUnits(),
    listNotifications({ limit: 5, type: 'VISITOR_ENTERED' }),
  ]);
  return { active: invitations.data.filter(isActive).slice(0, 5), units, arrivals };
}

function InvitationStatus({ invitation }: { invitation: InvitationDto }) {
  const status = invitation.accessPass?.status ?? invitation.status;
  const labels: Record<string, string> = {
    ACTIVE: dictionary.resident.detail.passStatusActive,
    USED: dictionary.resident.detail.passStatusUsed,
    REGISTERED: dictionary.resident.invitations.statusRegistered,
    PENDING_REGISTRATION: dictionary.resident.invitations.statusPendingRegistration,
    NOT_ACTIVE_YET: dictionary.resident.invitations.statusNotActiveYet,
    EXPIRED: dictionary.resident.invitations.statusExpired,
    REVOKED: dictionary.resident.invitations.statusRevoked,
  };
  return (
    <StatusBadge
      label={labels[status] ?? status}
      tone={status === 'REVOKED' ? 'denied' : status === 'ACTIVE' ? 'authorized' : 'neutral'}
    />
  );
}

export default function ResidentHomePage() {
  const { user } = useAuth();
  const resource = useLiveResource(loadHome);
  const { data } = resource;
  return (
    <div className="space-y-6">
      <section className="relative overflow-hidden rounded-2xl bg-slate-900 p-6 text-white sm:p-8">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-16 -top-24 h-64 w-64 rounded-full border-[32px] border-emerald-400/10"
        />
        <p className="relative text-sm text-slate-300">
          {dictionary.resident.home.welcome}, {user?.fullName}
        </p>
        <h1 className="relative mt-3 max-w-lg text-3xl font-semibold tracking-tight sm:text-4xl">
          {t.residentTitle}
        </h1>
        <p className="relative mt-3 max-w-md text-sm leading-6 text-slate-300">
          {t.residentDescription}
        </p>
        {data?.units.length !== 0 && (
          <Link
            href="/resident/invitations/new"
            className="relative mt-6 inline-flex min-h-12 items-center justify-center gap-2 rounded-control bg-emerald-400 px-5 py-3 text-sm font-semibold text-slate-950 hover:bg-emerald-300"
          >
            <Plus size={19} aria-hidden="true" />
            {dictionary.resident.home.newInvitationButton}
          </Link>
        )}
      </section>
      <RefreshStatus {...resource} onRefresh={resource.refresh} />
      {!data && resource.error && (
        <ErrorState
          title={dictionary.resident.common.errorTitle}
          retryLabel={t.retry}
          onRetry={resource.refresh}
        />
      )}
      {!data && !resource.error && <LoadingState label={dictionary.resident.common.loading} />}
      {data && (
        <>
          <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
            <section className="overflow-hidden rounded-card border border-slate-200 bg-white">
              <div className="flex items-center justify-between gap-3 border-b border-slate-100 p-5">
                <h2 className="font-semibold text-slate-900">{t.activePasses}</h2>
                <Link
                  href="/resident/invitations"
                  className="inline-flex min-h-11 items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-900"
                >
                  {t.viewAll}
                  <ArrowUpRight size={15} aria-hidden="true" />
                </Link>
              </div>
              {data.active.length ? (
                <ul className="divide-y divide-slate-100">
                  {data.active.map((invitation) => (
                    <li key={invitation.id}>
                      <Link
                        href={`/resident/invitations/${invitation.id}`}
                        className="flex flex-wrap items-center justify-between gap-3 p-5 transition-colors hover:bg-slate-50"
                      >
                        <div className="min-w-0">
                          <p className="break-words text-sm font-semibold text-slate-900">
                            {invitation.visitorName}
                          </p>
                          <p className="mt-1 text-xs text-slate-500">
                            {invitation.unitDisplayName} ·{' '}
                            {formatInTimeZone(
                              invitation.validFrom,
                              invitation.organizationTimezone,
                            )}
                          </p>
                          <LatestAttempt
                            attempt={invitation.accessPass?.latestAttempt}
                            timeZone={invitation.organizationTimezone}
                            className="mt-1"
                          />
                        </div>
                        <InvitationStatus invitation={invitation} />
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="p-8 text-center">
                  <Ticket size={28} className="mx-auto text-slate-300" aria-hidden="true" />
                  <p className="mt-3 text-sm font-semibold text-slate-700">{t.noActivePasses}</p>
                  <p className="mt-2 text-sm text-slate-500">{t.noActivePassesBody}</p>
                </div>
              )}
            </section>
            <section className="overflow-hidden rounded-card border border-slate-200 bg-white">
              <div className="flex items-center justify-between gap-3 border-b border-slate-100 p-5">
                <h2 className="font-semibold text-slate-900">{t.recentArrivals}</h2>
                <Link
                  href="/resident/notifications"
                  className="inline-flex min-h-11 items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-900"
                >
                  {t.viewAll}
                  <ArrowUpRight size={15} aria-hidden="true" />
                </Link>
              </div>
              {data.arrivals.data.length ? (
                <ul className="divide-y divide-slate-100">
                  {data.arrivals.data.map((notification) => (
                    <li key={notification.id} className="flex gap-3 p-5">
                      <span
                        className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${notification.readAt ? 'bg-slate-200' : 'bg-emerald-500'}`}
                        aria-hidden="true"
                      />
                      <div>
                        <p className="text-sm leading-6 text-slate-700">
                          {renderNotificationMessage(notification)}
                        </p>
                        <p className="mt-1 text-xs text-slate-400">
                          {formatInTimeZone(
                            notification.createdAt,
                            notification.organizationTimezone,
                          )}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="p-8 text-center">
                  <Bell size={28} className="mx-auto text-slate-300" aria-hidden="true" />
                  <p className="mt-3 text-sm text-slate-500">{t.noArrivals}</p>
                </div>
              )}
            </section>
          </div>
          <section className="flex flex-wrap items-center gap-3 rounded-card border border-slate-200 bg-white p-4">
            <House size={20} className="text-slate-400" aria-hidden="true" />
            <div className="min-w-0">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                {data.units.length ? t.yourHomes : t.noUnits}
              </h2>
              <p className="mt-1 text-sm text-slate-700">
                {data.units.length
                  ? data.units
                      .map((unit) => `${unit.displayName} · ${unit.organizationName}`)
                      .join(' / ')
                  : t.noUnitsBody}
              </p>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
