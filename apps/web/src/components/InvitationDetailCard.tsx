'use client';

import { useState } from 'react';
import { Button, StatusBadge, type StatusTone } from '@acceso/ui';
import type {
  AccessPassEffectiveStatus,
  InvitationDto,
  InvitationEffectiveStatus,
} from '@acceso/types';
import { revokeAccessPass, revokeInvitation } from '@/lib/resources';
import { getErrorMessage } from '@/lib/error-messages';
import { formatInTimeZone } from '@/lib/timezone';
import { formatRecurrenceSchedule } from '@/lib/recurrence';
import { ConfirmDialog } from './ConfirmDialog';
import { LatestAttempt } from './LatestAttempt';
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

const PASS_STATUS_TONE: Record<AccessPassEffectiveStatus, StatusTone> = {
  ACTIVE: 'authorized',
  NOT_ACTIVE_YET: 'warning',
  EXPIRED: 'neutral',
  REVOKED: 'denied',
  USED: 'neutral',
};

function passStatusLabel(status: AccessPassEffectiveStatus): string {
  switch (status) {
    case 'ACTIVE':
      return t.passStatusActive;
    case 'NOT_ACTIVE_YET':
      return t.passStatusNotActiveYet;
    case 'EXPIRED':
      return t.passStatusExpired;
    case 'REVOKED':
      return t.passStatusRevoked;
    case 'USED':
      return t.passStatusUsed;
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
  const [confirmPassRevokeOpen, setConfirmPassRevokeOpen] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canRevoke = invitation.status !== 'REVOKED' && invitation.status !== 'REGISTERED';
  const accessPass = invitation.accessPass;
  const canRevokePass =
    accessPass !== null && accessPass.status !== 'REVOKED' && accessPass.status !== 'USED';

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
      setError(getErrorMessage(err, dictionary));
    } finally {
      setConfirmOpen(false);
    }
  }

  async function handleRevokePass() {
    setError(null);
    try {
      const updatedPass = await revokeAccessPass(invitation.id);
      onRevoked({ ...invitation, accessPass: updatedPass });
    } catch (err) {
      setError(getErrorMessage(err, dictionary));
    } finally {
      setConfirmPassRevokeOpen(false);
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
        <div>
          <dt className="text-sm text-slate-500">{t.accessLabel}</dt>
          <dd className="text-sm font-medium text-slate-900">
            {invitation.type === 'SINGLE_USE'
              ? dictionary.experience.singleUseHint
              : invitation.type === 'DAY_PASS'
                ? dictionary.experience.dayPassHint
                : dictionary.experience.recurringHint}
          </dd>
        </div>
        {invitation.recurrence && (
          <div>
            <dt className="text-sm text-slate-500">{t.recurrenceScheduleLabel}</dt>
            <dd className="text-sm font-medium text-slate-900">
              {formatRecurrenceSchedule(invitation.recurrence, dictionary.shared.daysOfWeekShort)}
            </dd>
          </div>
        )}
        {invitation.recurrence?.maxVisits != null && (
          <div>
            <dt className="text-sm text-slate-500">{t.recurrenceMaxVisitsLabel}</dt>
            <dd className="text-sm font-medium text-slate-900">
              {invitation.recurrence.maxVisits}
            </dd>
          </div>
        )}
      </dl>

      {invitation.status === 'REVOKED' && (
        <p className="mt-4 text-sm text-danger-700">{t.revoked}</p>
      )}

      {accessPass && (
        <div className="mt-6 border-t border-slate-100 pt-4">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-medium text-slate-700">{t.passLabel}</p>
            <StatusBadge
              tone={PASS_STATUS_TONE[accessPass.status]}
              label={passStatusLabel(accessPass.status)}
            />
          </div>
          <p className="mt-1 text-sm text-slate-600">{t.passRegisteredNote}</p>
          <LatestAttempt
            attempt={accessPass.latestAttempt}
            timeZone={timeZone}
            showNote
            className="mt-3 rounded-control bg-slate-50 p-3"
          />
          {(accessPass.lastEntryAt ?? accessPass.lastExitAt) && (
            <dl className="mt-3 flex flex-col gap-1 text-sm">
              {accessPass.lastEntryAt && (
                <div className="flex justify-between">
                  <dt className="text-slate-500">{t.lastEntryLabel}</dt>
                  <dd className="font-medium text-slate-900">
                    {formatInTimeZone(accessPass.lastEntryAt, timeZone)}
                  </dd>
                </div>
              )}
              {accessPass.lastExitAt && (
                <div className="flex justify-between">
                  <dt className="text-slate-500">{t.lastExitLabel}</dt>
                  <dd className="font-medium text-slate-900">
                    {formatInTimeZone(accessPass.lastExitAt, timeZone)}
                  </dd>
                </div>
              )}
            </dl>
          )}
          {accessPass.status === 'REVOKED' && (
            <p className="mt-2 text-sm text-danger-700">{t.passRevoked}</p>
          )}
          {canRevokePass && (
            <div className="mt-3">
              <Button type="button" variant="danger" onClick={() => setConfirmPassRevokeOpen(true)}>
                {t.revokePassButton}
              </Button>
            </div>
          )}
        </div>
      )}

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
        <p role="alert" className="mt-4 text-sm text-danger-600">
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

      <ConfirmDialog
        open={confirmPassRevokeOpen}
        title={t.confirmRevokePassTitle}
        body={t.confirmRevokePassBody}
        confirmLabel={t.confirmRevokePassButton}
        cancelLabel={dictionary.resident.common.cancel}
        onConfirm={handleRevokePass}
        onCancel={() => setConfirmPassRevokeOpen(false)}
      />
    </div>
  );
}
