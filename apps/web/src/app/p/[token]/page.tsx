'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { QRCodeSVG } from 'qrcode.react';
import { Button, StatusBadge, type StatusTone } from '@acceso/ui';
import type { PassResolveResponseDto } from '@acceso/types';
import { resolveAccessPassToken } from '@/lib/resources';
import { formatInTimeZone } from '@/lib/timezone';
import { BrandMark } from '@/components/BrandMark';
import { Modal } from '@/components/Modal';
import { ErrorState } from '@/components/PageStates';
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
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [copyFeedback, setCopyFeedback] = useState('');

  useEffect(() => {
    let cancelled = false;
    resolveAccessPassToken(params.token)
      .then((response) => {
        if (!cancelled) {
          setResult(response);
          setLoadError(false);
        }
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [params.token, attempt]);

  const qrValue =
    typeof window !== 'undefined' ? `${window.location.origin}/p/${params.token}` : '';
  const hasQr = result?.state === 'VALID' || result?.state === 'NOT_ACTIVE_YET';

  // A visitor opens this at the gate, often already being waved forward -
  // the QR must be visible without scrolling on a small phone (checked at
  // 375px), so it renders first, right under a minimal header, ahead of
  // any status copy or metadata. States with no QR (expired/revoked/used/
  // invalid) fall back to the plain centered message layout below.
  if (loadError) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center p-6">
        <ErrorState
          title={dictionary.experience.passLoadError}
          retryLabel={dictionary.experience.retry}
          onRetry={() => {
            setLoadError(false);
            setAttempt((value) => value + 1);
          }}
        />
      </main>
    );
  }

  if (hasQr) {
    return (
      <main className="flex min-h-screen flex-col items-center px-4 pb-10 pt-5">
        <div className="flex w-full max-w-md flex-col items-center">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-500">
            <BrandMark size={18} />
            {t.title}
          </div>

          {!result && <p className="mt-6 text-sm text-slate-500">{t.loading}</p>}

          {result && (
            <>
              <div className="mt-3 flex flex-col items-center rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <QRCodeSVG value={qrValue} size={224} level="M" marginSize={4} />
              </div>

              <div className="mt-3 flex items-center gap-2">
                <StatusBadge tone={STATUS_TONE[result.state]} label={copyFor(result.state).title} />
              </div>
              <p className="mt-1 text-center text-xs text-slate-500">{t.brightnessHint}</p>
              <button
                type="button"
                onClick={() => setFullscreen(true)}
                className="mt-2 min-h-11 rounded-control px-3 text-sm font-medium text-slate-700 underline underline-offset-2"
              >
                {t.fullscreenButton}
              </button>

              <Modal open={fullscreen} onClose={() => setFullscreen(false)} title={t.title}>
                <QRCodeSVG
                  value={qrValue}
                  size={360}
                  level="M"
                  marginSize={4}
                  className="h-auto w-full"
                />
              </Modal>
              <Button
                type="button"
                variant="secondary"
                className="mt-2"
                onClick={() => {
                  void navigator.clipboard
                    ?.writeText(qrValue)
                    .then(() => setCopyFeedback(dictionary.experience.copied))
                    .catch(() => setCopyFeedback(dictionary.experience.copyFailed));
                  if (!navigator.clipboard) setCopyFeedback(dictionary.experience.copyFailed);
                }}
              >
                {dictionary.experience.copyPass}
              </Button>
              <p
                className="mt-2 max-w-xs text-center text-xs leading-5 text-slate-500"
                role="status"
              >
                {copyFeedback || dictionary.experience.keepPass}
              </p>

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
            </>
          )}
        </div>
      </main>
    );
  }

  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="flex w-full max-w-md flex-col items-center rounded-lg border border-slate-200 bg-white p-6 text-center shadow-sm">
        <h1 className="text-xl font-bold text-slate-900">{t.title}</h1>

        {!result && <p className="mt-4 text-sm text-slate-500">{t.loading}</p>}

        {result && (
          <div className="mt-4 flex w-full flex-col items-center">
            <StatusBadge tone={STATUS_TONE[result.state]} label={copyFor(result.state).title} />
            <p className="mt-2 text-sm text-slate-600">{copyFor(result.state).body}</p>
          </div>
        )}
      </div>
    </main>
  );
}
