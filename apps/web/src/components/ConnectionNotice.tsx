'use client';

import { useSyncExternalStore } from 'react';
import { WifiOff } from 'lucide-react';
import { getDictionary } from '@/i18n/get-dictionary';

function subscribe(callback: () => void) {
  window.addEventListener('online', callback);
  window.addEventListener('offline', callback);
  return () => {
    window.removeEventListener('online', callback);
    window.removeEventListener('offline', callback);
  };
}

export function useOnlineStatus() {
  return useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
}

export function ConnectionNotice() {
  const online = useOnlineStatus();
  if (online) return null;
  return (
    <div
      role="status"
      className="text-warning-800 flex items-start gap-3 border-b border-warning-200 bg-warning-50 px-4 py-3 text-sm"
    >
      <WifiOff size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
      <p>{getDictionary().experience.offline}</p>
    </div>
  );
}
