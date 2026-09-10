'use client';

import { useEffect, useRef, useState } from 'react';
import { usePolling } from './use-polling';

/** Keep the last successful response visible while refreshing; ignore superseded requests. */
export function useLiveResource<T>(load: () => Promise<T>) {
  const [state, setState] = useState<{
    load: typeof load;
    data: T | null;
    error: boolean;
    refreshing: boolean;
    updatedAt: Date | null;
  }>({ load, data: null, error: false, refreshing: true, updatedAt: null });
  const refreshRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    let disposed = false;
    let pending = false;
    async function refresh() {
      if (pending) return;
      pending = true;
      setState((current) => ({
        load,
        data: current.load === load ? current.data : null,
        updatedAt: current.load === load ? current.updatedAt : null,
        error: current.load === load ? current.error : false,
        refreshing: true,
      }));
      try {
        const data = await load();
        if (!disposed)
          setState({ load, data, error: false, refreshing: false, updatedAt: new Date() });
      } catch {
        if (!disposed) setState((current) => ({ ...current, error: true, refreshing: false }));
      } finally {
        pending = false;
      }
    }
    refreshRef.current = () => void refresh();
    void refresh();
    return () => {
      disposed = true;
      refreshRef.current = () => undefined;
    };
  }, [load]);

  usePolling(() => refreshRef.current());
  return {
    ...state,
    data: state.load === load ? state.data : null,
    refresh: () => refreshRef.current(),
  };
}
