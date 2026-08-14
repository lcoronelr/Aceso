'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { AuthenticatedUserDto } from '@acceso/types';
import { bootstrapSession } from './api';
import { getMe, login as loginRequest, logout as logoutRequest } from './resources';

interface AuthState {
  user: AuthenticatedUserDto | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<AuthenticatedUserDto>;
  logout: () => Promise<void>;
  /** First organization where the user is an ORGANIZATION_ADMIN, if any. */
  adminOrganizationId: string | null;
  /** Whether the user has a RESIDENT membership in at least one organization. */
  isResident: boolean;
  /** Whether the user has a SECURITY_GUARD membership in at least one organization. */
  isGuard: boolean;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthenticatedUserDto | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      const restored = await bootstrapSession();
      if (restored) {
        try {
          const me = await getMe();
          if (!cancelled) setUser(me);
        } catch {
          if (!cancelled) setUser(null);
        }
      }
      if (!cancelled) setLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  async function login(email: string, password: string): Promise<AuthenticatedUserDto> {
    const result = await loginRequest(email, password);
    setUser(result.user);
    return result.user;
  }

  async function logout(): Promise<void> {
    await logoutRequest();
    setUser(null);
  }

  const adminOrganizationId =
    user?.memberships.find((m) => m.role === 'ORGANIZATION_ADMIN')?.organizationId ?? null;
  const isResident = user?.memberships.some((m) => m.role === 'RESIDENT') ?? false;
  const isGuard = user?.memberships.some((m) => m.role === 'SECURITY_GUARD') ?? false;

  return (
    <AuthContext.Provider
      value={{ user, loading, login, logout, adminOrganizationId, isResident, isGuard }}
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
