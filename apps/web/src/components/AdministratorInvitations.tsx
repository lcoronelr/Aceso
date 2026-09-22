'use client';
import { useCallback, useState, type FormEvent } from 'react';
import { Button, StatusBadge } from '@acceso/ui';
import type { ActivationInfoDto } from '@acceso/types';
import {
  listAdministratorInvitations,
  manageAdministratorInvitation,
  inviteAdministrator,
} from '@/lib/resources';
import { useLiveResource } from '@/lib/use-live-resource';
import { ApiError } from '@/lib/api';
import { getDictionary, defaultLocale } from '@/i18n/get-dictionary';
import { getErrorMessage } from '@/lib/error-messages';
import { FormField, inputClassName } from './FormField';
import { Modal } from './Modal';
import { ConfirmDialog } from './ConfirmDialog';
import { RefreshStatus } from './RefreshStatus';
import { LoadingState, ErrorState } from './PageStates';
import { ActivationDelivery, deliveryMessage } from './ActivationDelivery';
const d = getDictionary();
const t = d.onboarding;
export function AdministratorInvitations({ organizationId }: { organizationId: string }) {
  const load = useCallback(() => listAdministratorInvitations(organizationId), [organizationId]);
  const resource = useLiveResource(load);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [mode, setMode] = useState<'NEW' | 'EXISTING'>('NEW');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [activation, setActivation] = useState<ActivationInfoDto | null>(null);
  const [revokeId, setRevokeId] = useState<string | null>(null);
  async function manage(id: string, action: 'resend' | 'revoke') {
    setBusy(true);
    setError('');
    setActivation(null);
    try {
      const result = await manageAdministratorInvitation(organizationId, id, action);
      if (action === 'resend') setActivation(result);
      setRevokeId(null);
    } catch (err) {
      setError(getErrorMessage(err, d));
      setRevokeId(null);
    } finally {
      setBusy(false);
      resource.refresh();
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setActivation(null);
    try {
      setActivation(
        await inviteAdministrator(organizationId, {
          adminEmail: email,
          adminFullName: name,
          adminAccountMode: mode,
        }),
      );
      setOpen(false);
      setEmail('');
      setName('');
    } catch (err) {
      setError(err instanceof ApiError && err.status === 409 ? t.conflict : t.createUncertain);
    } finally {
      setBusy(false);
      resource.refresh();
    }
  }
  return (
    <section className="mt-6 space-y-4 rounded-card border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{t.admins}</h2>
        <Button
          type="button"
          disabled={busy}
          onClick={() => {
            setError('');
            setOpen(true);
          }}
        >
          {t.invite}
        </Button>
      </div>
      <RefreshStatus {...resource} onRefresh={resource.refresh} />
      {error && !open && (
        <p role="alert" className="text-sm text-danger-700">
          {error}
        </p>
      )}
      {activation && <ActivationDelivery key={activation.activationUrl} activation={activation} />}
      {!resource.data && resource.error ? (
        <ErrorState
          title={d.errors.default}
          retryLabel={d.experience.retry}
          onRetry={resource.refresh}
        />
      ) : !resource.data ? (
        <LoadingState label={d.admin.common.loading} />
      ) : resource.data.length === 0 ? (
        <p className="text-sm text-slate-500">{t.noAdmins}</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {resource.data.map((row) => (
            <li key={row.membershipId} className="space-y-3 py-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium">{row.fullName}</p>
                  <p className="break-all text-sm text-slate-500">{row.email}</p>
                </div>
                <StatusBadge
                  tone={
                    row.status === 'ACTIVATED'
                      ? 'authorized'
                      : row.status === 'REVOKED'
                        ? 'denied'
                        : 'warning'
                  }
                  label={
                    t[
                      (
                        {
                          PENDING: 'pending',
                          ACTIVATED: 'activated',
                          REVOKED: 'revoked',
                          EXPIRED: 'expired',
                        } as const
                      )[row.status]
                    ]
                  }
                />
              </div>
              {row.status !== 'ACTIVATED' && (
                <>
                  {row.status !== 'REVOKED' && (
                    <p className="text-sm text-slate-600">
                      {deliveryMessage(row.deliveryStatus ?? undefined, row.deliveryError)}
                    </p>
                  )}
                  {row.expiresAt && (
                    <p className="text-xs text-slate-500">
                      {t.expires}: {new Date(row.expiresAt).toLocaleString(defaultLocale)}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={busy}
                      onClick={() => void manage(row.membershipId, 'resend')}
                    >
                      {t.resend}
                    </Button>
                    {row.status !== 'REVOKED' && (
                      <Button
                        type="button"
                        variant="danger"
                        disabled={busy}
                        onClick={() => setRevokeId(row.membershipId)}
                      >
                        {t.revoke}
                      </Button>
                    )}
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <Modal open={open} title={t.invite} onClose={() => setOpen(false)} dismissible={!busy}>
        <form onSubmit={(event) => void submit(event)} className="space-y-4">
          <FormField htmlFor="invite-mode" label={t.accountMode}>
            <select
              id="invite-mode"
              className={inputClassName}
              value={mode}
              onChange={(e) => setMode(e.target.value as 'NEW' | 'EXISTING')}
            >
              <option value="NEW">{t.newAccount}</option>
              <option value="EXISTING">{t.existingAccount}</option>
            </select>
          </FormField>
          <p className="text-sm text-slate-500">{t.accountHelp}</p>
          <FormField htmlFor="invite-name" label={t.name}>
            <input
              id="invite-name"
              className={inputClassName}
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              maxLength={200}
            />
          </FormField>
          <FormField htmlFor="invite-email" label={t.email}>
            <input
              id="invite-email"
              type="email"
              className={inputClassName}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              maxLength={254}
            />
          </FormField>
          {error && (
            <p role="alert" className="text-sm text-danger-700">
              {error}
            </p>
          )}
          <Button type="submit" disabled={busy}>
            {t.invite}
          </Button>
        </form>
      </Modal>
      <ConfirmDialog
        open={!!revokeId}
        title={t.revoke}
        body={t.revokeBody}
        confirmLabel={t.revoke}
        cancelLabel={d.platform.common.cancel}
        onCancel={() => setRevokeId(null)}
        onConfirm={() => manage(revokeId!, 'revoke')}
      />
    </section>
  );
}
