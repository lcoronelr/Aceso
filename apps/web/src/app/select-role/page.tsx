'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import type { MembershipSummaryDto } from '@acceso/types';
import { Button } from '@acceso/ui';
import { useAuth } from '@/lib/auth-context';
import { getDictionary } from '@/i18n/get-dictionary';

const dictionary = getDictionary();
const t = dictionary.selectRole;

const ROLE_LABEL: Record<MembershipSummaryDto['role'], string> = {
  ORGANIZATION_ADMIN: t.roleOrganizationAdmin,
  RESIDENT: t.roleResident,
  SECURITY_GUARD: t.roleSecurityGuard,
};

const ROLE_HOME: Record<MembershipSummaryDto['role'], string> = {
  ORGANIZATION_ADMIN: '/admin',
  RESIDENT: '/resident',
  SECURITY_GUARD: '/security',
};

/**
 * Shown only when a user's memberships resolve to more than one distinct
 * (role, organization) combination — see AuthProvider.hasAmbiguousContext.
 * Login/layout guards route here instead of silently picking the first
 * membership found. See docs/security.md "First-run role routing."
 */
export default function SelectRolePage() {
  const { user, loading, availableContexts, selectContext, isPlatformSuperAdmin } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/login');
    }
  }, [loading, user, router]);

  if (loading || !user) {
    return null;
  }

  function handleSelect(membership: MembershipSummaryDto) {
    selectContext(membership);
    router.push(ROLE_HOME[membership.role]);
  }

  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-sm rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-bold text-slate-900">{t.title}</h1>
        <p className="mt-2 text-sm text-slate-600">{t.body}</p>

        <div className="mt-6 flex flex-col gap-2">
          {isPlatformSuperAdmin && (
            <Button
              type="button"
              variant="secondary"
              className="justify-between"
              onClick={() => router.push('/platform')}
            >
              <span>{t.rolePlatformSuperAdmin}</span>
            </Button>
          )}
          {availableContexts.map((membership) => (
            <Button
              key={`${membership.role}:${membership.organizationId}`}
              type="button"
              variant="secondary"
              className="justify-between"
              onClick={() => handleSelect(membership)}
            >
              <span>
                {ROLE_LABEL[membership.role]} — {membership.organizationName}
              </span>
            </Button>
          ))}
        </div>
      </div>
    </main>
  );
}
