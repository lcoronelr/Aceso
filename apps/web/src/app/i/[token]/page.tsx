'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import type { TokenResolveResponseDto } from '@acceso/types';
import { resolveInvitationToken } from '@/lib/resources';
import { formatInTimeZone } from '@/lib/timezone';
import { getDictionary } from '@/i18n/get-dictionary';

const dictionary = getDictionary();
const t = dictionary.invitationLookup;

function copyFor(state: TokenResolveResponseDto['state']): { title: string; body: string } {
  switch (state) {
    case 'VALID':
      return { title: t.validTitle, body: t.validBody };
    case 'NOT_ACTIVE_YET':
      return { title: t.notActiveYetTitle, body: t.notActiveYetBody };
    case 'EXPIRED':
      return { title: t.expiredTitle, body: t.expiredBody };
    case 'REVOKED':
      return { title: t.revokedTitle, body: t.revokedBody };
    case 'INVALID':
      return { title: t.invalidTitle, body: t.invalidBody };
  }
}

export default function InvitationLookupPage() {
  const params = useParams<{ token: string }>();
  const [result, setResult] = useState<TokenResolveResponseDto | null>(null);

  useEffect(() => {
    let cancelled = false;
    resolveInvitationToken(params.token)
      .then((response) => {
        if (!cancelled) setResult(response);
      })
      .catch(() => {
        if (!cancelled) setResult({ state: 'INVALID' });
      });
    return () => {
      cancelled = true;
    };
  }, [params.token]);

  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-bold text-slate-900">{t.title}</h1>

        {!result && <p className="mt-4 text-sm text-slate-500">{t.loading}</p>}

        {result && (
          <div className="mt-4">
            <p className="text-lg font-semibold text-slate-900">{copyFor(result.state).title}</p>
            <p className="mt-1 text-sm text-slate-600">{copyFor(result.state).body}</p>

            {(result.state === 'VALID' || result.state === 'NOT_ACTIVE_YET') && (
              <dl className="mt-4 flex flex-col gap-2 border-t border-slate-100 pt-4 text-sm">
                <div className="flex justify-between">
                  <dt className="text-slate-500">{t.organization}</dt>
                  <dd className="font-medium text-slate-900">{result.organizationName}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500">{t.unit}</dt>
                  <dd className="font-medium text-slate-900">{result.unitLabel}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="shrink-0 text-slate-500">{t.validity}</dt>
                  <dd className="text-right font-medium text-slate-900">
                    {formatInTimeZone(result.validFrom!, result.organizationTimezone!)} —{' '}
                    {formatInTimeZone(result.validUntil!, result.organizationTimezone!)}
                  </dd>
                </div>
              </dl>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
