'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import { Button } from '@acceso/ui';
import { useAuth } from '@/lib/auth-context';
import { getDictionary } from '@/i18n/get-dictionary';

const dictionary = getDictionary();

const NAV_ITEMS = [
  { href: '/resident', labelKey: 'home' as const },
  { href: '/resident/invitations/new', labelKey: 'newInvitation' as const },
  { href: '/resident/invitations', labelKey: 'invitations' as const },
];

export default function ResidentLayout({ children }: { children: React.ReactNode }) {
  const { user, loading, isResident, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!loading && (!user || !isResident)) {
      router.replace('/login');
    }
  }, [loading, user, isResident, router]);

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
        <div className="px-4 py-4">
          <span className="text-lg font-bold text-slate-900">Acceso</span>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-2 pb-2 md:flex-col md:overflow-visible md:pb-4">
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
              </Link>
            );
          })}
        </nav>
      </aside>

      <div className="flex-1">
        <header className="flex items-center justify-between border-b border-slate-200 bg-white px-6 py-3">
          <span className="text-sm text-slate-500">{user.email}</span>
          <Button
            type="button"
            variant="secondary"
            onClick={() => void logout().then(() => router.replace('/login'))}
          >
            {dictionary.auth.logout}
          </Button>
        </header>
        <main className="p-6">{children}</main>
      </div>
    </div>
  );
}
