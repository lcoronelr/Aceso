'use client';

import { createContext, useContext, type ReactNode } from 'react';

const AdminOrgContext = createContext<string | null>(null);

export function AdminOrgProvider({
  organizationId,
  children,
}: {
  organizationId: string;
  children: ReactNode;
}) {
  return <AdminOrgContext.Provider value={organizationId}>{children}</AdminOrgContext.Provider>;
}

/** The admin's active organization id — always set inside /admin, since AdminLayout redirects otherwise. */
export function useAdminOrganizationId(): string {
  const organizationId = useContext(AdminOrgContext);
  if (!organizationId) {
    throw new Error('useAdminOrganizationId must be used within /admin');
  }
  return organizationId;
}
