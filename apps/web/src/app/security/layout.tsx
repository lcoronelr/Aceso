'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@acceso/ui';
import { useAuth } from '@/lib/auth-context';
import { getDictionary } from '@/i18n/get-dictionary';
import { InstallAppButton } from '@/components/InstallAppButton';
import { BrandMark } from '@/components/BrandMark';

const dictionary = getDictionary();

export default function SecurityLayout({ children }: { children: React.ReactNode }) {
  const { user, loading, isGuard, hasAmbiguousContext, logout } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (loading || isGuard) return;
    if (!user) {
      router.replace('/login');
    } else if (hasAmbiguousContext) {
      router.replace('/select-role');
    } else {
      router.replace('/login');
    }
  }, [loading, user, isGuard, hasAmbiguousContext, router]);

  if (loading || !user || !isGuard) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">
        {dictionary.security.common.loading}
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <header className="flex items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-3 sm:px-4">
        <span className="flex shrink-0 items-center gap-2 text-lg font-bold text-slate-900">
          <BrandMark size={26} />
          Acceso
        </span>
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <span className="hidden items-center gap-1.5 text-xs font-medium text-success-700 sm:flex">
            <span className="h-2 w-2 rounded-full bg-success-500" aria-hidden="true" />
            {dictionary.security.header.onlineStatus}
          </span>
          <InstallAppButton
            label={dictionary.install.buttonLabel}
            title={dictionary.install.modalTitle}
            iosInstructions={dictionary.install.iosInstructions}
            androidInstructions={dictionary.install.androidInstructions}
            closeLabel={dictionary.install.closeButton}
            className="hidden whitespace-nowrap text-xs font-medium text-slate-500 underline-offset-2 hover:text-slate-900 hover:underline sm:inline"
          />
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
