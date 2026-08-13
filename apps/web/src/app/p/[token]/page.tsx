'use client';

import { useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { QRCodeSVG } from 'qrcode.react';
import { StatusBadge, type StatusTone } from '@acceso/ui';
import type { PassResolveResponseDto } from '@acceso/types';
import { resolveAccessPassToken } from '@/lib/resources';
import { formatInTimeZone } from '@/lib/timezone';
import { getDictionary } from '@/i18n/get-dictionary';

const dictionary = getDictionary();
const t = dictionary.pass;

const STATUS_TONE: Record<PassResolveResponseDto['state'], StatusTone> = {
  VALID: 'authorized',
  NOT_ACTIVE_YET: 'warning',
  EXPIRED: 'neutral',
  REVOKED: 'denied',
  USED: 'neutral',
  INVALID: 'denied',
};

function copyFor(state: PassResolveResponseDto['state']): { title: string; body: string } {
  switch (state) {
    case 'VALID':
      return { title: t.validTitle, body: t.validBody };
    case 'NOT_ACTIVE_YET':
      return { title: t.notActiveYetTitle, body: t.notActiveYetBody };
    case 'EXPIRED':
      return { title: t.expiredTitle, body: t.expiredBody };
    case 'REVOKED':
      return { title: t.revokedTitle, body: t.revokedBody };
    case 'USED':
      return { title: t.usedTitle, body: t.usedBody };
    case 'INVALID':
      return { title: t.invalidTitle, body: t.invalidBody };
  }
}

export default function AccessPassPage() {
  const params = useParams<{ token: string }>();
  const [result, setResult] = useState<PassResolveResponseDto | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    resolveAccessPassToken(params.token)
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

  async function toggleFullscreen() {
    if (!cardRef.current) return;
    if (!document.fullscreenElement) {
      await cardRef.current.requestFullscreen().catch(() => undefined);
      setFullscreen(true);
    } else {
      await document.exitFullscreen().catch(() => undefined);
      setFullscreen(false);
    }
  }

  const qrValue =
    typeof window !== 'undefined' ? `${window.location.origin}/p/${params.token}` : '';

  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-10">
      <div
        ref={cardRef}
        className="flex w-full max-w-md flex-col items-center rounded-lg border border-slate-200 bg-white p-6 text-center shadow-sm"
      >
        <h1 className="text-xl font-bold text-slate-900">{t.title}</h1>

        {!result && <p className="mt-4 text-sm text-slate-500">{t.loading}</p>}

        {result && (
          <div className="mt-4 flex w-full flex-col items-center">
            <StatusBadge tone={STATUS_TONE[result.state]} label={copyFor(result.state).title} />
            <p className="mt-2 text-sm text-slate-600">{copyFor(result.state).body}</p>

            {(result.state === 'VALID' || result.state === 'NOT_ACTIVE_YET') && (
              <>
                <div className="mt-6 rounded-lg border border-slate-200 bg-white p-4">
                  <QRCodeSVG value={qrValue} size={240} level="M" marginSize={2} />
                </div>
                <p className="mt-3 text-xs text-slate-500">{t.brightnessHint}</p>
                <button
                  type="button"
                  onClick={() => void toggleFullscreen()}
                  className="mt-2 text-xs font-medium text-slate-700 underline"
                >
                  {fullscreen ? t.exitFullscreenButton : t.fullscreenButton}
                </button>
              </>
            )}

            {(result.state === 'VALID' || result.state === 'NOT_ACTIVE_YET') && (
              <dl className="mt-6 flex w-full flex-col gap-2 border-t border-slate-100 pt-4 text-left text-sm">
                <div className="flex justify-between">
                  <dt className="text-slate-500">{t.organization}</dt>
                  <dd className="font-medium text-slate-900">{result.organizationName}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500">{t.destination}</dt>
                  <dd className="font-medium text-slate-900">{result.unitLabel}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500">{t.visitor}</dt>
                  <dd className="font-medium text-slate-900">{result.visitorName}</dd>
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
