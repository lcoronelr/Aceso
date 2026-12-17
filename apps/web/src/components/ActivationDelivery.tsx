'use client';
import { useState } from 'react';
import type { ActivationInfoDto } from '@acceso/types';
import { Button } from '@acceso/ui';
import { getDictionary } from '@/i18n/get-dictionary';
const t = getDictionary().onboarding;
export function deliveryMessage(
  status: ActivationInfoDto['deliveryStatus'],
  error?: string | null,
) {
  if (status === 'MANUAL') return t.manual;
  if (status === 'FAILED') {
    if (error === 'EMAIL_TEST_SENDER_RESTRICTED') return t.testSenderRestricted;
    if (error === 'EMAIL_PROVIDER_ACCESS_DENIED') return t.providerAccessDenied;
    if (error === 'EMAIL_RATE_LIMITED') return t.emailRateLimited;
  }
  return status === 'SENT'
    ? t.sent
    : status === 'FAILED'
      ? t.failed
      : status === 'DEVELOPMENT'
        ? t.development
        : t.sending;
}
export function ActivationDelivery({ activation }: { activation: ActivationInfoDto }) {
  const [feedback, setFeedback] = useState('');
  return (
    <div className="space-y-3 rounded-card border border-slate-200 bg-slate-50 p-4">
      <p
        role="status"
        className={`text-sm ${activation.deliveryStatus === 'FAILED' ? 'text-danger-700' : 'text-slate-700'}`}
      >
        {deliveryMessage(activation.deliveryStatus, activation.deliveryError)}
      </p>
      {activation.activationUrl && (
        <>
          <p className="text-xs text-slate-500">{t.linkHelp}</p>
          <p className="select-all break-all rounded bg-white p-2 text-xs text-slate-700">
            {activation.activationUrl}
          </p>
          <Button
            variant="secondary"
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(activation.activationUrl!);
                setFeedback(t.copied);
              } catch {
                setFeedback(t.copyFailed);
              }
            }}
          >
            {t.copy}
          </Button>
          {feedback && (
            <p role="status" className="text-sm">
              {feedback}
            </p>
          )}
        </>
      )}
    </div>
  );
}
