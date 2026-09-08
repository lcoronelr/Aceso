'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { Button, StatusBadge } from '@acceso/ui';
import type { VisitorDetailDto } from '@acceso/types';
import { useAdminOrganizationId } from '@/lib/admin-org-context';
import { getVisitor, updateVisitorStatus } from '@/lib/resources';
import { formatInTimeZone } from '@/lib/timezone';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { LoadingState, ErrorState } from '@/components/PageStates';
import { getDictionary } from '@/i18n/get-dictionary';

const dictionary = getDictionary();
const t = dictionary.admin;

export default function VisitorDetailPage() {
  const organizationId = useAdminOrganizationId();
  const params = useParams<{ visitorId: string }>();
  const [visitor, setVisitor] = useState<VisitorDetailDto | null>(null);
  const [error, setError] = useState(false);
  const [statusConfirmOpen, setStatusConfirmOpen] = useState(false);

  async function load() {
    setError(false);
    try {
      setVisitor(await getVisitor(organizationId, params.visitorId));
    } catch {
      setError(true);
    }
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.visitorId]);

  if (error) {
    return (
      <ErrorState
        title={t.common.errorTitle}
        retryLabel={t.common.errorRetry}
        onRetry={() => void load()}
      />
    );
  }
  if (!visitor) {
    return <LoadingState label={t.common.loading} />;
  }

  const isBlocked = visitor.status === 'BLOCKED';

  return (
    <div>
      <Link
        href="/admin/visitors"
        className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700 hover:underline"
      >
        <ArrowLeft size={16} /> {t.visitors.backToList}
      </Link>

      <div className="mt-2 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{visitor.fullName}</h1>
          {visitor.phone && <p className="text-sm text-slate-500">{visitor.phone}</p>}
        </div>
        <div className="flex items-center gap-3">
          <StatusBadge
            tone={isBlocked ? 'denied' : 'authorized'}
            label={isBlocked ? t.common.statusBlocked : t.common.statusActive}
          />
          {visitor.status !== 'ARCHIVED' && (
            <Button
              type="button"
              variant={isBlocked ? 'secondary' : 'danger'}
              onClick={() => setStatusConfirmOpen(true)}
            >
              {isBlocked ? t.visitors.unblockButton : t.visitors.blockButton}
            </Button>
          )}
        </div>
      </div>

      <h2 className="mt-6 text-lg font-semibold text-slate-900">
        {t.visitors.recentActivityTitle}
      </h2>
      {visitor.recentEvents.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">{t.visitors.noRecentActivity}</p>
      ) : (
        <ul className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
          {visitor.recentEvents.map((event) => (
            <li key={event.id} className="flex items-center justify-between px-4 py-3">
              <div>
                <p className="text-sm font-medium text-slate-900">
                  {event.eventType} — {event.unitLabel}
                </p>
                <p className="text-xs text-slate-500">{event.gateName}</p>
              </div>
              <span className="text-xs text-slate-500">
                {formatInTimeZone(event.occurredAt, event.organizationTimezone)}
              </span>
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={statusConfirmOpen}
        title={isBlocked ? t.visitors.unblockButton : t.visitors.blockButton}
        body={isBlocked ? t.visitors.confirmUnblockBody : t.visitors.confirmBlockBody}
        confirmLabel={t.common.confirmButton}
        cancelLabel={t.common.cancel}
        onCancel={() => setStatusConfirmOpen(false)}
        onConfirm={async () => {
          await updateVisitorStatus(organizationId, visitor.id, isBlocked ? 'ACTIVE' : 'BLOCKED');
          setStatusConfirmOpen(false);
          await load();
        }}
      />
    </div>
  );
}
