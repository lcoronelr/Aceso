'use client';

import { useEffect, useRef } from 'react';

const DEFAULT_POLL_INTERVAL_MS = 20_000;

/**
 * Re-runs `callback` on a fixed interval, alongside whatever fetch the
 * caller already does on mount/dependency-change. This app has no
 * push/real-time infrastructure (no websockets, no SSE, nothing —
 * confirmed absent everywhere in the codebase) — this is the
 * deliberately simple stand-in: good enough for a guard's entry to show
 * up on the resident/admin/platform boards within ~20s without a manual
 * reload, without building real-time infra for a pilot-scale app. Skips
 * firing while the tab is hidden so a backgrounded tab doesn't keep
 * making requests nobody will see.
 */
export function usePolling(
  callback: () => void,
  intervalMs: number = DEFAULT_POLL_INTERVAL_MS,
): void {
  const callbackRef = useRef(callback);
  useEffect(() => {
    callbackRef.current = callback;
  }, [callback]);

  useEffect(() => {
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        callbackRef.current();
      }
    }, intervalMs);
    return () => clearInterval(interval);
  }, [intervalMs]);
}
