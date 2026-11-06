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
          // Daily work first; one-time and occasional setup separately.
          { href: '/admin', label: t.dashboard, icon: LayoutDashboard, group: t.groupDaily },
          { href: '/admin/access', label: t.access, icon: History, group: t.groupDaily },
          { href: '/admin/visitors', label: t.visitors, icon: Contact, group: t.groupDaily },
          { href: '/admin/vehicles', label: t.vehicles, icon: Car, group: t.groupDaily },
          { href: '/admin/units', label: t.units, icon: House, group: t.groupSetup },
          { href: '/admin/residents', label: t.residents, icon: Users, group: t.groupSetup },
          { href: '/admin/guards', label: t.guards, icon: Shield, group: t.groupSetup },
          { href: '/admin/gates', label: t.gates, icon: DoorOpen, group: t.groupSetup },
          { href: '/admin/settings', label: t.settings, icon: Settings, group: t.groupSetup },
          { href: '/admin/audit', label: t.audit, icon: ClipboardList, group: t.groupSetup },
        ]}
      >
        {children}
      </PortalShell>
    </AdminOrgProvider>
  );
}
