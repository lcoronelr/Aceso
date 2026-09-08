'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import { Button } from '@acceso/ui';
import { useAuth } from '@/lib/auth-context';
import { getDictionary } from '@/i18n/get-dictionary';
import { getUnreadNotificationCount } from '@/lib/resources';
import { usePolling } from '@/lib/use-polling';
import { InstallAppButton } from '@/components/InstallAppButton';
import { BrandMark } from '@/components/BrandMark';

const dictionary = getDictionary();

const NAV_ITEMS = [
  { href: '/resident', labelKey: 'home' as const },
  { href: '/resident/invitations/new', labelKey: 'newInvitation' as const },
  { href: '/resident/invitations', labelKey: 'invitations' as const },
  { href: '/resident/vehicles', labelKey: 'vehicles' as const },
  { href: '/resident/notifications', labelKey: 'notifications' as const },
];

export default function ResidentLayout({ children }: { children: React.ReactNode }) {
  const { user, loading, isResident, hasAmbiguousContext, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    if (!user || !isResident) return;
    let cancelled = false;
    getUnreadNotificationCount()
      .then((result) => {
        if (!cancelled) setUnreadCount(result.count);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // Re-checks whenever the resident navigates — cheap single-count fetch.
  }, [user, isResident, pathname]);

  // Plus a timer, independent of navigation — the app has no push/
  // real-time infrastructure, so this is how a resident finds out about a
  // guard's entry confirmation without reloading. See use-polling.ts.
  usePolling(() => {
    if (!user || !isResident) return;
    getUnreadNotificationCount()
      .then((result) => setUnreadCount(result.count))
      .catch(() => undefined);
  });

  useEffect(() => {
    if (loading || isResident) return;
    if (!user) {
      router.replace('/login');
    } else if (hasAmbiguousContext) {
      router.replace('/select-role');
    } else {
      router.replace('/login');
    }
  }, [loading, user, isResident, hasAmbiguousContext, router]);

  if (loading || !user || !isResident) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">
        {dictionary.resident.common.loading}
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="border-b border-slate-200 bg-white md:w-56 md:border-b-0 md:border-r">
        <div className="flex items-center gap-2 px-4 py-4">
          <BrandMark size={28} />
          <span className="text-lg font-bold text-slate-900">Acceso</span>
        </div>
        <nav className="scroll-shadow-x flex gap-1 overflow-x-auto px-2 pb-2 md:flex-col md:overflow-visible md:bg-none md:pb-4">
          {NAV_ITEMS.map((item) => {
            const active =
              pathname === item.href ||
              (item.href === '/resident/invitations' &&
                pathname.startsWith('/resident/invitations') &&
                pathname !== '/resident/invitations/new');
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`whitespace-nowrap rounded-md px-3 py-2 text-sm font-medium ${
                  active ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {dictionary.resident.nav[item.labelKey]}
                {item.href === '/resident/notifications' && unreadCount > 0 && (
                  <span className="ml-2 inline-flex min-w-[1.25rem] items-center justify-center rounded-full bg-danger-600 px-1.5 py-0.5 text-xs font-bold text-white">
                    {unreadCount}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
      </aside>

      <div className="flex-1">
        <header className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 sm:px-6">
          <span className="min-w-0 truncate text-sm text-slate-500">{user.email}</span>
          <div className="flex shrink-0 items-center gap-3 sm:gap-4">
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
        <main className="p-6">{children}</main>
      </div>
    </div>
  );
}
