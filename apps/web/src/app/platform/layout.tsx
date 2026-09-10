'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Building2 } from 'lucide-react';
import { PortalShell } from '@/components/PortalShell';
import { useAuth } from '@/lib/auth-context';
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
  const { user, loading, isPlatformSuperAdmin, hasAmbiguousContext } = useAuth();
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
    <PortalShell
      title={dictionary.experience.platform}
      items={[{ href: '/platform', label: t.nav.organizations, icon: Building2 }]}
    >
      {children}
    </PortalShell>
  );
}
