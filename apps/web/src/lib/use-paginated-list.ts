'use client';

import { useEffect, useState } from 'react';
import type { PaginatedDto } from '@acceso/types';
import type { ListParams } from './resources';

/**
 * Shared list-page state machine (page/search/status + fetch lifecycle)
 * reused by the units/residents/gates/guards list screens, so pagination
 * and loading/error/empty handling stays consistent without four
 * near-identical copies of the same effect.
 */
export function usePaginatedList<T>(
  fetcher: (params: ListParams) => Promise<PaginatedDto<T>>,
  organizationId: string | null,
) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [data, setData] = useState<PaginatedDto<T> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    // Filters changing invalidates whatever page the user was on; this
    // can't be computed during render since `page` is independently
    // user-navigable (Pagination component) between filter changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPage(1);
  }, [search, status]);

  useEffect(() => {
    if (!organizationId) return;
    let cancelled = false;
    // Standard fetch-on-dependency-change pattern: synchronously flag
    // loading/clear stale errors before the async fetch below resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setError(null);

    fetcher({ page, search: search || undefined, status: status || undefined })
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Error');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organizationId, page, search, status, reloadKey]);

  return {
    data,
    loading,
    error,
    page,
    setPage,
    search,
    setSearch,
    status,
    setStatus,
    reload: () => setReloadKey((k) => k + 1),
  };
}
