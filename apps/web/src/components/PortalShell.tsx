'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Menu, ArrowLeftRight, LogOut, type LucideIcon } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { getDictionary } from '@/i18n/get-dictionary';
import { BrandMark } from './BrandMark';
import { Modal } from './Modal';
import { InstallAppButton } from './InstallAppButton';
import { ConnectionNotice } from './ConnectionNotice';

export interface PortalNavItem {
  href: string;
  label: string;
  shortLabel?: string;
  icon: LucideIcon;
  badge?: number;
  mobile?: boolean;
  /** Section heading in the sidebar and menu; items with the same label share one. */
  group?: string;
}

export function PortalShell({
  children,
  items,
  title,
  mobileTabs = false,
}: {
  children: ReactNode;
  items: PortalNavItem[];
  title: string;
  mobileTabs?: boolean;
}) {
  const dictionary = getDictionary();
  const t = dictionary.experience;
  const { user, logout, availableContexts, isPlatformSuperAdmin } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [logoutError, setLogoutError] = useState(false);
  const tabs = items.filter((item) => item.mobile !== false);

  function activeHref(options: PortalNavItem[]) {
    return options
      .filter((item) => pathname === item.href || pathname.startsWith(`${item.href}/`))
      .sort((a, b) => b.href.length - a.href.length)[0]?.href;
  }

  function groupedNavigation(options: PortalNavItem[], idPrefix: string) {
    if (!options.some((item) => item.group)) return navigation(options);
    // One section per group label, in order of first appearance.
    const labels = [...new Set(options.map((item) => item.group ?? ''))];
    const groups = labels.map((label) => ({
      label,
      items: options.filter((item) => (item.group ?? '') === label),
    }));
    const active = activeHref(options);
    return groups.map((group, index) => (
      <div
        key={group.label || index}
        role="group"
        aria-labelledby={group.label ? `${idPrefix}-group-${index}` : undefined}
        className={index > 0 ? 'pt-4' : undefined}
      >
        {group.label && (
          <p
            id={`${idPrefix}-group-${index}`}
            className="px-3 pb-1 text-xs font-semibold uppercase tracking-wider text-slate-400"
          >
            {group.label}
          </p>
        )}
        <div className="space-y-1">{navigation(group.items, false, active)}</div>
      </div>
    ));
  }

  function navigation(options: PortalNavItem[], compact = false, activeOverride?: string) {
    const active = activeOverride ?? activeHref(options);
    return options.map((item) => {
      const selected = item.href === active;
      const Icon = item.icon;
      return (
        <Link
          key={item.href}
          href={item.href}
          onClick={() => setMenuOpen(false)}
          aria-label={item.label}
          aria-current={selected ? 'page' : undefined}
          className={`${compact ? 'flex min-h-16 min-w-0 flex-1 flex-col justify-center gap-1 px-1 text-[11px]' : 'flex min-h-11 gap-3 rounded-control px-3 py-2.5 text-sm'} items-center font-medium transition-colors ${selected ? (compact ? 'text-blue-700' : 'bg-white text-blue-700 shadow-sm ring-1 ring-slate-200/70') : 'text-slate-600 hover:bg-white/70 hover:text-slate-900'}`}
        >
          <span className="relative shrink-0">
            <Icon size={compact ? 22 : 19} aria-hidden="true" />
            {!!item.badge && (
              <span className="absolute -right-3 -top-2 flex min-w-4 items-center justify-center rounded-full bg-danger-600 px-1 text-[10px] leading-4 text-white">
                {item.badge > 99 ? '99+' : item.badge}
              </span>
            )}
          </span>
          <span className={compact ? 'max-w-full truncate' : ''}>
            {compact ? (item.shortLabel ?? item.label) : item.label}
          </span>
        </Link>
      );
    });
  }

  async function signOut() {
    setSigningOut(true);
    setLogoutError(false);
    try {
      await logout();
      router.replace('/login');
    } catch {
      setLogoutError(true);
    } finally {
      setSigningOut(false);
    }
  }

  const accountActions = (
    <div className="flex flex-col gap-2">
      {availableContexts.length + Number(isPlatformSuperAdmin) > 1 && (
        <Link
          href="/select-role"
          onClick={() => setMenuOpen(false)}
          className="flex min-h-11 items-center gap-3 rounded-control px-3 text-sm text-slate-600 hover:bg-slate-100"
        >
          <ArrowLeftRight size={18} aria-hidden="true" />
          {t.switchContext}
        </Link>
      )}
      <InstallAppButton
        label={dictionary.install.buttonLabel}
        title={dictionary.install.modalTitle}
        iosInstructions={dictionary.install.iosInstructions}
        androidInstructions={dictionary.install.androidInstructions}
        closeLabel={dictionary.install.closeButton}
        className="min-h-11 rounded-control px-3 text-left text-sm font-medium text-slate-600 hover:bg-slate-100"
      />
      <button
        type="button"
        onClick={() => void signOut()}
        disabled={signingOut}
        className="flex min-h-11 items-center gap-3 rounded-control px-3 text-sm text-slate-600 hover:bg-slate-100 disabled:opacity-50"
      >
        <LogOut size={18} aria-hidden="true" />
        {dictionary.auth.logout}
      </button>
    </div>
  );

  return (
    <div className="min-h-screen md:flex">
      <a
        href="#portal-content"
        className="sr-only z-50 rounded-control bg-white p-3 text-slate-900 focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        {t.skip}
      </a>
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-slate-200/70 bg-[#eeeeF0]/90 md:flex">
        <Link href={items[0]?.href ?? '/'} className="flex items-center gap-3 px-6 py-8">
          <BrandMark size={30} />
          <span className="text-xl font-bold tracking-tight">Acceso</span>
        </Link>
        <p className="px-6 pb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
          {title}
        </p>
        <nav aria-label={t.navigation} className="flex-1 space-y-1 overflow-y-auto px-3">
          {groupedNavigation(items, 'sidebar')}
        </nav>
        <div className="border-t border-slate-200/70 p-4">{accountActions}</div>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-30 flex h-[76px] items-center justify-between gap-3 border-b border-slate-200/60 bg-[#f5f5f7]/85 px-4 backdrop-blur-xl sm:px-6 lg:px-8">
          <Link
            href={items[0]?.href ?? '/'}
            className="flex min-w-0 items-center gap-2.5 md:pointer-events-none"
          >
            <span className="md:hidden">
              <BrandMark size={28} />
            </span>
            <span className="truncate text-sm font-semibold text-slate-900">{title}</span>
          </Link>
          <div className="flex min-w-0 items-center gap-2">
            <span className="hidden truncate text-sm text-slate-500 sm:block">
              {user?.fullName}
            </span>
            <span
              aria-hidden="true"
              className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-xs font-semibold text-slate-600 shadow-sm ring-1 ring-slate-200/70 md:flex"
            >
              {user?.fullName
                ?.trim()
                .split(/\s+/)
                .slice(0, 2)
                .map((part) => part[0])
                .join('')}
            </span>
            <button
              type="button"
              onClick={(event) => {
                event.currentTarget.focus();
                setMenuOpen(true);
              }}
              aria-label={t.navigation}
              aria-haspopup="dialog"
              aria-expanded={menuOpen}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control text-slate-600 hover:bg-slate-100 md:hidden"
            >
              <Menu size={22} />
            </button>
          </div>
        </header>
        <ConnectionNotice />
        {logoutError && (
          <p role="alert" className="bg-danger-50 px-4 py-3 text-sm text-danger-700">
            {dictionary.errors.default}
          </p>
        )}
        <main
          id="portal-content"
          tabIndex={-1}
          className={`mx-auto max-w-7xl p-5 outline-none sm:p-8 lg:p-10 ${mobileTabs ? 'pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-8' : ''}`}
        >
          {children}
        </main>
      </div>
      {mobileTabs && (
        <nav
          aria-label={t.navigation}
          className="fixed inset-x-0 bottom-0 z-40 flex border-t border-slate-200/70 bg-white/90 px-2 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_20px_rgba(15,23,42,0.04)] backdrop-blur-xl md:hidden"
        >
          {navigation(tabs, true)}
        </nav>
      )}
      <Modal open={menuOpen} onClose={() => setMenuOpen(false)} title={title}>
        <nav aria-label={t.navigation} className="space-y-1">
          {groupedNavigation(items, 'menu')}
        </nav>
        <div className="mt-4 border-t border-slate-200 pt-3">
          <p className="mb-2 truncate px-3 text-xs text-slate-500">{user?.email}</p>
          {accountActions}
        </div>
      </Modal>
    </div>
  );
}
