'use client';

import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Button, StatusBadge, type StatusTone } from '@acceso/ui';
import type { InvitationDto, InvitationEffectiveStatus } from '@acceso/types';
import { useAuth } from '@/lib/auth-context';
import { usePaginatedList } from '@/lib/use-paginated-list';
import { listInvitations } from '@/lib/resources';
import { formatInTimeZone } from '@/lib/timezone';
import { LatestAttempt } from '@/components/LatestAttempt';
import { DataTable } from '@/components/DataTable';
import { Pagination } from '@/components/Pagination';
import { LoadingState, ErrorState, EmptyState } from '@/components/PageStates';
import { inputClassName } from '@/components/FormField';
import { getDictionary } from '@/i18n/get-dictionary';

const dictionary = getDictionary();
const t = dictionary.resident;

const STATUS_TONE: Record<InvitationEffectiveStatus, StatusTone> = {
  PENDING_REGISTRATION: 'authorized',
  NOT_ACTIVE_YET: 'warning',
  REGISTERED: 'authorized',
  EXPIRED: 'neutral',
  REVOKED: 'denied',
};

function statusLabel(status: InvitationEffectiveStatus): string {
  switch (status) {
    case 'PENDING_REGISTRATION':
      return t.invitations.statusPendingRegistration;
    case 'NOT_ACTIVE_YET':
      return t.invitations.statusNotActiveYet;
    case 'EXPIRED':
      return t.invitations.statusExpired;
    case 'REVOKED':
      return t.invitations.statusRevoked;
    case 'REGISTERED':
      return t.invitations.statusRegistered;
  }
}

export default function InvitationsListPage() {
  const { user } = useAuth();
  const router = useRouter();
  const list = usePaginatedList<InvitationDto>(
    (params) => listInvitations(params),
    user?.id ?? null,
  );

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-slate-900">{t.invitations.title}</h1>
        <Link
          href="/resident/invitations/new"
          className="inline-flex items-center justify-center rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800"
        >
          {t.invitations.newButton}
        </Link>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <select
          value={list.status}
          onChange={(event) => list.setStatus(event.target.value)}
          aria-label={t.invitations.status}
          className={inputClassName}
        >
          <option value="">{t.invitations.statusFilterAll}</option>
          <option value="PENDING_REGISTRATION">{t.invitations.statusPendingRegistration}</option>
          <option value="NOT_ACTIVE_YET">{t.invitations.statusNotActiveYet}</option>
          <option value="EXPIRED">{t.invitations.statusExpired}</option>
          <option value="REVOKED">{t.invitations.statusRevoked}</option>
        </select>
      </div>

      <div className="mt-4">
        {list.loading && <LoadingState label={t.common.loading} />}
        {!list.loading && list.error && (
          <ErrorState
            title={t.common.errorTitle}
            retryLabel={t.common.errorRetry}
            onRetry={list.reload}
          />
        )}
        {!list.loading && !list.error && list.data && list.data.data.length === 0 && (
          <EmptyState title={t.invitations.emptyTitle} body={t.invitations.emptyBody} />
        )}
        {!list.loading && !list.error && list.data && list.data.data.length > 0 && (
          <>
            <DataTable
              rows={list.data.data}
              rowKey={(invitation) => invitation.id}
              columns={[
                {
                  key: 'visitorName',
                  header: t.invitations.visitor,
                  render: (invitation) => invitation.visitorName,
                },
                {
                  key: 'unit',
                  header: t.invitations.unit,
                  render: (invitation) => invitation.unitDisplayName,
                },
                {
                  key: 'validity',
                  header: t.invitations.validity,
                  render: (invitation) =>
                    formatInTimeZone(invitation.validUntil, invitation.organizationTimezone),
                },
                {
                  key: 'status',
                  header: t.invitations.status,
                  render: (invitation) => (
                    <div className="flex flex-col items-start gap-1">
                      <StatusBadge
                        tone={STATUS_TONE[invitation.status]}
                        label={statusLabel(invitation.status)}
                      />
                      <LatestAttempt
                        attempt={invitation.accessPass?.latestAttempt}
                        timeZone={invitation.organizationTimezone}
                      />
                    </div>
                  ),
                },
              ]}
              onRowClick={(invitation) => router.push(`/resident/invitations/${invitation.id}`)}
            />
            <Pagination
              pagination={list.data.pagination}
              onPageChange={list.setPage}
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
