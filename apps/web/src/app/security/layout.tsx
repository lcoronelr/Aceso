'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@acceso/ui';
import { useAuth } from '@/lib/auth-context';
import { getDictionary } from '@/i18n/get-dictionary';

const dictionary = getDictionary();

export default function SecurityLayout({ children }: { children: React.ReactNode }) {
  const { user, loading, isGuard, logout } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && (!user || !isGuard)) {
      router.replace('/login');
    }
  }, [loading, user, isGuard, router]);

  if (loading || !user || !isGuard) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">
        {dictionary.security.common.loading}
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-950">
      <header className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-4 py-3">
        <span className="text-lg font-bold text-white">Acceso</span>
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1.5 text-xs font-medium text-emerald-400">
            <span className="h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
            {dictionary.security.header.onlineStatus}
          </span>
          <Button
            type="button"
            variant="secondary"
            onClick={() => void logout().then(() => router.replace('/login'))}
          >
            {dictionary.auth.logout}
          </Button>
        </div>
      </header>
      <main className="flex flex-1 flex-col p-4">{children}</main>
    </div>
  );
}
