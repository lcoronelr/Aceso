import type { Metadata } from 'next';
import Link from 'next/link';
import { StatusBadge } from '@acceso/ui';
import { getDictionary } from '@/i18n/get-dictionary';

// Operator-only status page: reached by typing /status, never linked from
// the product. `/` sends people straight to /login instead.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

async function checkApiHealth(): Promise<boolean> {
  // This runs server-side only (async Server Component), so unlike
  // src/lib/api.ts's client-side calls, an empty/relative API_URL doesn't
  // work here - Node's fetch() has no browser origin to resolve a relative
  // path against and throws. Prefer API_INTERNAL_URL (the same
  // private-network address the proxy in next.config.ts forwards to) since
  // that's always an absolute URL when this runs behind the proxy; fall
  // back to NEXT_PUBLIC_API_URL for local dev, where it's a real absolute
  // URL too (only empty in the proxied-deployment case, where
  // API_INTERNAL_URL is set instead).
  const apiUrl =
    process.env.API_INTERNAL_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

  try {
    const response = await fetch(`${apiUrl}/health`, { cache: 'no-store' });
    return response.ok;
  } catch {
    return false;
  }
}

export default async function StatusPage() {
  const dictionary = getDictionary();
  const apiHealthy = await checkApiHealth();

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center gap-8 px-6 py-16">
      <div>
        <h1 className="text-4xl font-bold tracking-tight">{dictionary.home.title}</h1>
        <p className="mt-3 text-lg text-slate-600">{dictionary.home.tagline}</p>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
          {dictionary.home.statusLabel}
        </h2>
        <p className="mt-2 text-slate-600">{dictionary.home.statusDescription}</p>
        <div className="mt-4">
          <StatusBadge
            tone={apiHealthy ? 'authorized' : 'denied'}
            label={apiHealthy ? dictionary.home.apiHealthy : dictionary.home.apiUnhealthy}
          />
        </div>
      </div>

      <Link
        href="/login"
        className="inline-flex w-fit items-center justify-center rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800"
      >
        {dictionary.home.goToLogin}
      </Link>
    </main>
  );
}
