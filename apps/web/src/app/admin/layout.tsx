'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  House,
  Users,
  Shield,
  DoorOpen,
  Contact,
  Car,
  History,
  ClipboardList,
  Settings,
} from 'lucide-react';
import { PortalShell } from '@/components/PortalShell';
import { useAuth } from '@/lib/auth-context';
import { AdminOrgProvider } from '@/lib/admin-org-context';
import { getDictionary } from '@/i18n/get-dictionary';

const dictionary = getDictionary();

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const { user, loading, adminOrganizationId, hasAmbiguousContext } = useAuth();
  const router = useRouter();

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

  const t = dictionary.admin.nav;
  return (
    <AdminOrgProvider organizationId={adminOrganizationId}>
      <PortalShell
        title={
          user.memberships.find((membership) => membership.organizationId === adminOrganizationId)
            ?.organizationName ?? dictionary.experience.admin
        }
        items={[
          { href: '/admin', label: t.dashboard, icon: LayoutDashboard },
          { href: '/admin/units', label: t.units, icon: House },
          { href: '/admin/residents', label: t.residents, icon: Users },
          { href: '/admin/guards', label: t.guards, icon: Shield },
          { href: '/admin/gates', label: t.gates, icon: DoorOpen },
          { href: '/admin/visitors', label: t.visitors, icon: Contact },
          { href: '/admin/vehicles', label: t.vehicles, icon: Car },
          { href: '/admin/access', label: t.access, icon: History },
          { href: '/admin/audit', label: t.audit, icon: ClipboardList },
          { href: '/admin/settings', label: t.settings, icon: Settings },
        ]}
      >
        {children}
      </PortalShell>
    </AdminOrgProvider>
  );
}
