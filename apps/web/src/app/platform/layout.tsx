'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@acceso/ui';
import { useAuth } from '@/lib/auth-context';
import { BrandMark } from '@/components/BrandMark';
import { getDictionary } from '@/i18n/get-dictionary';

const dictionary = getDictionary();
const t = dictionary.platform;

/**
 * Gates on isPlatformSuperAdmin, mirroring admin/layout.tsx's pattern for
 * adminOrganizationId — but simpler: no per-organization context provider,
 * since every page under here reads its organizationId from the URL
 * (drilling into a specific condo), not from "my own org."
 */
export default function PlatformLayout({ children }: { children: React.ReactNode }) {
  const { user, loading, isPlatformSuperAdmin, hasAmbiguousContext, logout } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (loading || isPlatformSuperAdmin) return;
    if (!user) {
      router.replace('/login');
    } else if (hasAmbiguousContext) {
      router.replace('/select-role');
    } else {
      router.replace('/login');
    }
  }, [loading, user, isPlatformSuperAdmin, hasAmbiguousContext, router]);

  if (loading || !user || !isPlatformSuperAdmin) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">
        {t.common.loading}
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 sm:px-6">
        <div className="flex items-center gap-2">
          <BrandMark size={28} />
          <span className="text-lg font-bold text-slate-900">Acceso</span>
          <span className="ml-2 rounded-full bg-slate-900 px-2 py-0.5 text-xs font-semibold text-white">
            {t.nav.organizations}
          </span>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden min-w-0 truncate text-sm text-slate-500 sm:inline">
            {user.email}
          </span>
          <Button
            type="button"
            variant="secondary"
            onClick={() => void logout().then(() => router.replace('/login'))}
          >
            {t.common.logout}
          </Button>
        </div>
      </header>
      <main className="flex-1 p-6">{children}</main>
    </div>
  );
}
