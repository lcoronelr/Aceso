'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { House, Ticket, Plus, Bell, Car } from 'lucide-react';
import { PortalShell } from '@/components/PortalShell';
import { useAuth } from '@/lib/auth-context';
import { getDictionary } from '@/i18n/get-dictionary';
import { getUnreadNotificationCount } from '@/lib/resources';
import { usePolling } from '@/lib/use-polling';

const dictionary = getDictionary();

export default function ResidentLayout({ children }: { children: React.ReactNode }) {
  const { user, loading, isResident, hasAmbiguousContext } = useAuth();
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

  const t = dictionary.experience;
  return (
    <PortalShell
      title={t.resident}
      mobileTabs
      items={[
        { href: '/resident', label: t.home, icon: House },
        {
          href: '/resident/invitations/new',
          label: dictionary.resident.nav.newInvitation,
          shortLabel: t.inviteTab,
          icon: Plus,
        },
        {
          href: '/resident/invitations',
          label: dictionary.resident.nav.invitations,
          shortLabel: t.invitations,
          icon: Ticket,
        },
        {
          href: '/resident/notifications',
          label: dictionary.resident.nav.notifications,
          shortLabel: t.notifications,
          icon: Bell,
          badge: unreadCount,
        },
        {
          // Rarely used: in the menu, not the phone tab bar.
          href: '/resident/vehicles',
          label: dictionary.resident.nav.vehicles,
          shortLabel: t.vehicles,
          icon: Car,
          mobile: false,
        },
      ]}
    >
      {children}
    </PortalShell>
  );
}
