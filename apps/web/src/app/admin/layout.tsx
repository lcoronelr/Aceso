'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import { Button } from '@acceso/ui';
import { useAuth } from '@/lib/auth-context';
import { AdminOrgProvider } from '@/lib/admin-org-context';
import { BrandMark } from '@/components/BrandMark';
import { getDictionary } from '@/i18n/get-dictionary';

const dictionary = getDictionary();

const NAV_ITEMS = [
  { href: '/admin', labelKey: 'dashboard' as const },
  { href: '/admin/units', labelKey: 'units' as const },
  { href: '/admin/residents', labelKey: 'residents' as const },
  { href: '/admin/guards', labelKey: 'guards' as const },
  { href: '/admin/gates', labelKey: 'gates' as const },
  { href: '/admin/visitors', labelKey: 'visitors' as const },
  { href: '/admin/vehicles', labelKey: 'vehicles' as const },
  { href: '/admin/access', labelKey: 'access' as const },
  { href: '/admin/audit', labelKey: 'audit' as const },
  { href: '/admin/settings', labelKey: 'settings' as const },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const { user, loading, adminOrganizationId, hasAmbiguousContext, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (loading || adminOrganizationId) return;
    if (!user) {
      router.replace('/login');
    } else if (hasAmbiguousContext) {
      router.replace('/select-role');
    } else {
      router.replace('/login');
    }
  }, [loading, user, adminOrganizationId, hasAmbiguousContext, router]);

  if (loading || !user || !adminOrganizationId) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">
        {dictionary.admin.common.loading}
      </div>
    );
  }

  return (
    <AdminOrgProvider organizationId={adminOrganizationId}>
      <div className="flex min-h-screen flex-col md:flex-row">
        <aside className="border-b border-slate-200 bg-white md:w-56 md:border-b-0 md:border-r">
          <div className="flex items-center gap-2 px-4 py-4">
            <BrandMark size={28} />
            <span className="text-lg font-bold text-slate-900">Acceso</span>
          </div>
          <nav className="scroll-shadow-x flex gap-1 overflow-x-auto px-2 pb-2 md:flex-col md:overflow-visible md:bg-none md:pb-4">
            {NAV_ITEMS.map((item) => {
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`whitespace-nowrap rounded-md px-3 py-2 text-sm font-medium ${
                    active ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {dictionary.admin.nav[item.labelKey]}
                </Link>
              );
            })}
          </nav>
        </aside>

        <div className="flex-1">
          <header className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 sm:px-6">
            <span className="min-w-0 truncate text-sm text-slate-500">{user.email}</span>
            <Button
              type="button"
              variant="secondary"
              className="shrink-0"
              onClick={() => void logout().then(() => router.replace('/login'))}
            >
              {dictionary.auth.logout}
            </Button>
          </header>
          <main className="p-6">{children}</main>
        </div>
      </div>
    </AdminOrgProvider>
  );
}
