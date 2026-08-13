'use client';

import { useState } from 'react';
import { Button, StatusBadge, type StatusTone } from '@acceso/ui';
import type { InvitationDto, InvitationEffectiveStatus } from '@acceso/types';
import { revokeInvitation } from '@/lib/resources';
import { ApiError } from '@/lib/api';
import { formatInTimeZone } from '@/lib/timezone';
import { ConfirmDialog } from './ConfirmDialog';
import { getDictionary } from '@/i18n/get-dictionary';

const dictionary = getDictionary();
const t = dictionary.resident.detail;
const tInvitations = dictionary.resident.invitations;

const STATUS_TONE: Record<InvitationEffectiveStatus, StatusTone> = {
  PENDING_REGISTRATION: 'authorized',
  NOT_ACTIVE_YET: 'warning',
  REGISTERED: 'authorized',
  EXPIRED: 'neutral',
  REVOKED: 'denied',
};

function statusLabel(status: InvitationEffectiveStatus): string {
  switch (status) {
    case 'PENDING_REGISTRATION':
      return tInvitations.statusPendingRegistration;
    case 'NOT_ACTIVE_YET':
      return tInvitations.statusNotActiveYet;
    case 'EXPIRED':
      return tInvitations.statusExpired;
    case 'REVOKED':
      return tInvitations.statusRevoked;
    case 'REGISTERED':
      return tInvitations.statusRegistered;
  }
}

export interface InvitationDetailCardProps {
  invitation: InvitationDto;
  /** Only present immediately after creation — never re-derivable afterward. */
  shareUrl?: string;
  timeZone: string;
  onRevoked: (updated: InvitationDto) => void;
}

export function InvitationDetailCard({
  invitation,
  shareUrl,
  timeZone,
  onRevoked,
}: InvitationDetailCardProps) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canRevoke = invitation.status !== 'REVOKED' && invitation.status !== 'REGISTERED';

  async function handleCopy() {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopyFeedback(true);
      setTimeout(() => setCopyFeedback(false), 2000);
    } catch {
      // Clipboard API can be unavailable (older browsers, insecure
      // context) — the link is still visible/selectable as plain text.
    }
  }

  async function handleShare() {
    if (!shareUrl) return;
    if (navigator.share) {
      try {
        await navigator.share({ url: shareUrl, title: t.title });
      } catch {
        // User cancelled the native share sheet — not an error.
      }
    } else {
      await handleCopy();
    }
  }

  function handleWhatsApp() {
    if (!shareUrl) return;
    const text = encodeURIComponent(`${t.whatsAppMessage}${shareUrl}`);
    window.open(`https://wa.me/?text=${text}`, '_blank', 'noopener,noreferrer');
  }

  async function handleRevoke() {
    setError(null);
    try {
      const updated = await revokeInvitation(invitation.id);
      onRevoked(updated);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Error');
    } finally {
      setConfirmOpen(false);
    }
  }

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-slate-500">{t.visitor}</p>
          <p className="text-lg font-semibold text-slate-900">{invitation.visitorName}</p>
        </div>
        <StatusBadge tone={STATUS_TONE[invitation.status]} label={statusLabel(invitation.status)} />
      </div>

      <dl className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <dt className="text-sm text-slate-500">{t.destination}</dt>
          <dd className="text-sm font-medium text-slate-900">{invitation.unitDisplayName}</dd>
        </div>
        <div>
          <dt className="text-sm text-slate-500">{t.validity}</dt>
          <dd className="text-sm font-medium text-slate-900">
            {formatInTimeZone(invitation.validFrom, timeZone)} —{' '}
            {formatInTimeZone(invitation.validUntil, timeZone)}
          </dd>
        </div>
      </dl>

      {invitation.status === 'REVOKED' && <p className="mt-4 text-sm text-red-700">{t.revoked}</p>}

      {shareUrl && (
        <div className="mt-6 border-t border-slate-100 pt-4">
          <p className="text-sm font-medium text-slate-700">{t.shareLinkLabel}</p>
          <p className="mt-1 break-all rounded-md bg-slate-50 p-3 text-sm text-slate-600">
            {shareUrl}
          </p>
          <div className="mt-3 flex flex-wrap gap-3">
            <Button type="button" variant="secondary" onClick={() => void handleCopy()}>
              {copyFeedback ? t.copied : t.copyLink}
            </Button>
            <Button type="button" variant="secondary" onClick={() => void handleShare()}>
              {t.share}
            </Button>
            <Button type="button" variant="secondary" onClick={handleWhatsApp}>
              {t.shareWhatsApp}
            </Button>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="mt-4 text-sm text-red-600">
          {error}
        </p>
      )}

      {canRevoke && (
        <div className="mt-6 border-t border-slate-100 pt-4">
          <Button type="button" variant="danger" onClick={() => setConfirmOpen(true)}>
            {t.revokeButton}
          </Button>
        </div>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title={t.confirmRevokeTitle}
        body={t.confirmRevokeBody}
        confirmLabel={t.confirmRevokeButton}
        cancelLabel={dictionary.resident.common.cancel}
        onConfirm={handleRevoke}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}
