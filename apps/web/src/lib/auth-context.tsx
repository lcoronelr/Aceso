'use client';

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import type { AuthenticatedUserDto, MembershipSummaryDto } from '@acceso/types';
import { bootstrapSession, isSessionlessPath } from './api';
import { getMe, login as loginRequest, logout as logoutRequest } from './resources';

const SELECTED_MEMBERSHIP_KEY = 'acceso:selectedMembership';

interface AuthState {
  user: AuthenticatedUserDto | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<AuthenticatedUserDto>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<AuthenticatedUserDto>;
  /** The organization where the user is acting as ORGANIZATION_ADMIN, if any. */
  adminOrganizationId: string | null;
  /** Whether the user is currently acting as a RESIDENT. */
  isResident: boolean;
  /** Whether the user is currently acting as a SECURITY_GUARD. */
  isGuard: boolean;
  /**
   * Platform-level, not org-scoped — deliberately independent of
   * memberships/effectiveRole above (see User.platformRole's schema
   * comment: never grantable through the org-provisioning path). A user
   * can be this AND have org memberships at the same time; login/
   * select-role treat "platform" as one more option alongside whatever
   * memberships resolve to, rather than folding it into the
   * membership-based ambiguity system.
   */
  isPlatformSuperAdmin: boolean;
  /**
   * More than one (role, organization) combination exists for this user —
   * routing cannot pick one automatically without silently guessing. See
   * /select-role and docs/security.md "First-run role routing."
   */
  hasAmbiguousContext: boolean;
  /** Distinct (role, organization) combinations the user could act as. */
  availableContexts: MembershipSummaryDto[];
  /** Persists which (role, organization) the user chose at /select-role. */
  selectContext: (membership: MembershipSummaryDto) => void;
}

const AuthContext = createContext<AuthState | null>(null);

function readStoredSelection(): MembershipSummaryDto | null {
  if (typeof window === 'undefined') return null;
  const raw = window.sessionStorage.getItem(SELECTED_MEMBERSHIP_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as MembershipSummaryDto;
  } catch {
    return null;
  }
}

export function distinctContexts(memberships: MembershipSummaryDto[]): MembershipSummaryDto[] {
  const seen = new Set<string>();
  const result: MembershipSummaryDto[] = [];
  for (const membership of memberships) {
    const key = `${membership.role}:${membership.organizationId}`;
    if (!seen.has(key)) {
      seen.add(key);
      result.push(membership);
    }
  }
  return result;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthenticatedUserDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<MembershipSummaryDto | null>(null);
  // Visitor and legal pages never read the session; restore it only once
  // the user reaches a page that does (see isSessionlessPath).
  const deferBootstrap = isSessionlessPath(usePathname());
  const bootstrapped = useRef(false);

  useEffect(() => {
    if (deferBootstrap || bootstrapped.current) return;
    let cancelled = false;

    (async () => {
      const restored = await bootstrapSession();
      if (restored) {
        try {
          const me = await getMe();
          if (!cancelled) {
            setUser(me);
            setSelected(readStoredSelection());
          }
        } catch {
          if (!cancelled) setUser(null);
        }
      }
      if (!cancelled) {
        bootstrapped.current = true;
        setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [deferBootstrap]);

  async function login(email: string, password: string): Promise<AuthenticatedUserDto> {
    window.sessionStorage.removeItem(SELECTED_MEMBERSHIP_KEY);
    setSelected(null);
    const result = await loginRequest(email, password);
    setUser(result.user);
    return result.user;
  }

  async function logout(): Promise<void> {
    window.sessionStorage.removeItem(SELECTED_MEMBERSHIP_KEY);
    setSelected(null);
    await logoutRequest();
    setUser(null);
  }

  async function refreshUser() {
    const me = await getMe();
    setUser(me);
    return me;
  }

  function selectContext(membership: MembershipSummaryDto): void {
    window.sessionStorage.setItem(SELECTED_MEMBERSHIP_KEY, JSON.stringify(membership));
    setSelected(membership);
  }

  const availableContexts = distinctContexts(user?.memberships ?? []);
  const hasAmbiguousContext = availableContexts.length > 1;

  // A stored selection only applies if it still names a real, current
  // membership — a stale selection from a previous login (different
  // user, or a since-removed membership) is ignored rather than trusted.
  const activeSelection =
    selected &&
    availableContexts.some(
      (m) => m.role === selected.role && m.organizationId === selected.organizationId,
    )
      ? selected
      : null;

  // With no ambiguity, natural detection is unambiguous by definition —
  // used directly so the common single-role case never depends on
  // sessionStorage being populated. With ambiguity, only an explicit
  // activeSelection may resolve which role/organization is "current";
  // never silently fall back to "first membership found."
  const effectiveRole =
    activeSelection?.role ?? (hasAmbiguousContext ? null : (user?.memberships[0]?.role ?? null));
  const effectiveOrgId =
    activeSelection?.organizationId ??
    (hasAmbiguousContext ? null : (user?.memberships[0]?.organizationId ?? null));

  const adminOrganizationId = effectiveRole === 'ORGANIZATION_ADMIN' ? effectiveOrgId : null;
  const isResident = effectiveRole === 'RESIDENT';
  const isGuard = effectiveRole === 'SECURITY_GUARD';
  const isPlatformSuperAdmin = user?.platformRole === 'PLATFORM_SUPER_ADMIN';

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        login,
        logout,
        refreshUser,
        adminOrganizationId,
        isResident,
        isGuard,
        isPlatformSuperAdmin,
        hasAmbiguousContext,
        availableContexts,
        selectContext,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
