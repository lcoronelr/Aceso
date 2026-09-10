'use client';

import { RefreshCw } from 'lucide-react';
import { getDictionary } from '@/i18n/get-dictionary';

export function RefreshStatus({
  refreshing,
  updatedAt,
  error,
  onRefresh,
}: {
  refreshing: boolean;
  updatedAt: Date | null;
  error: boolean;
  onRefresh: () => void;
}) {
  const t = getDictionary().experience;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
      <p role={error ? 'status' : undefined} className={error ? 'text-warning-800' : ''}>
        {error
          ? t.stale
          : updatedAt
            ? `${t.updated} ${updatedAt.toLocaleTimeString('es-NI', { hour: '2-digit', minute: '2-digit' })}`
            : ''}
      </p>
      <button
        type="button"
        onClick={onRefresh}
        disabled={refreshing}
        className="inline-flex min-h-11 items-center gap-2 rounded-control px-3 text-sm font-medium hover:bg-slate-100 disabled:opacity-50"
      >
        <RefreshCw
          size={15}
          aria-hidden="true"
          className={refreshing ? 'animate-spin motion-reduce:animate-none' : ''}
        />
        {refreshing ? t.refreshing : t.refresh}
      </button>
    </div>
  );
}
