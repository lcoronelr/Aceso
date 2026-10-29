'use client';
import { Suspense, useCallback, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button } from '@acceso/ui';
import {
  activateAccount,
  inspectAccountInvitation,
  acceptAccountInvitation,
} from '@/lib/resources';
import { useAuth } from '@/lib/auth-context';
import { useLiveResource } from '@/lib/use-live-resource';
import { ApiError } from '@/lib/api';
import { getErrorMessage } from '@/lib/error-messages';
import { FormField, inputClassName } from '@/components/FormField';
import { getDictionary } from '@/i18n/get-dictionary';
const d = getDictionary();
const t = d.onboarding;
function Invitation({ token }: { token: string }) {
  const router = useRouter();
  const auth = useAuth();
  const [invalid, setInvalid] = useState(false);
  const load = useCallback(async () => {
    try {
      return await inspectAccountInvitation(token);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'AUTH_ACTIVATION_TOKEN_INVALID') setInvalid(true);
      throw err;
    }
  }, [token]);
  const resource = useLiveResource(load);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState(false);
  const invitation = resource.data;
  async function enter() {
    if (!invitation) return;
    setBusy(true);
    setError('');
    try {
      const me = invitation.requiresPassword
        ? await auth.login(invitation.email, password)
        : await auth.refreshUser();
      const membership = me.memberships.find((m) => m.organizationId === invitation.organizationId);
      if (!membership) {
        router.replace('/select-role');
        return;
      }
      auth.selectContext(membership);
      router.replace(
        membership.role === 'ORGANIZATION_ADMIN'
          ? '/admin'
          : membership.role === 'RESIDENT'
            ? '/resident'
            : '/security',
      );
    } catch (err) {
      setError(getErrorMessage(err, d));
    } finally {
      setBusy(false);
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!invitation) return;
    if (invitation.requiresPassword && password !== confirm) {
      setError(t.passwordMismatch);
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (invitation.requiresPassword) await activateAccount(token, password);
      else {
        if (auth.user?.email !== invitation.email) await auth.login(invitation.email, password);
        await acceptAccountInvitation(token);
      }
      setSuccess(true);
    } catch (err) {
      setError(getErrorMessage(err, d));
    } finally {
      setBusy(false);
    }
  }
  if (success)
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-semibold">{t.success}</h1>
        {error && (
          <p role="alert" className="text-sm text-danger-700">
            {error}
          </p>
        )}
        <Button onClick={() => void enter()} disabled={busy}>
          {t.enter}
        </Button>
      </div>
    );
  if (invalid)
    return (
      <p role="alert" className="text-sm text-danger-700">
        {t.invalid}
      </p>
    );
  if (!invitation)
    return resource.error ? (
      <div className="space-y-4">
        <p role="alert">{t.networkError}</p>
        <Button onClick={resource.refresh}>{d.experience.retry}</Button>
      </div>
    ) : (
      <p role="status">{t.loading}</p>
    );
  const needsLogin = !invitation.requiresPassword && auth.user?.email !== invitation.email;
  return (
    <div className="space-y-5">
      <div>
        <p className="text-sm text-slate-500">{t.welcome}</p>
        <h1 className="mt-1 text-2xl font-semibold">{invitation.organizationName}</h1>
        <p className="mt-2 break-all text-sm font-medium">{invitation.email}</p>
      </div>
      <p className="text-sm text-slate-600">
        {invitation.requiresPassword ? t.newHelp : t.existingHelp}
      </p>
      {needsLogin && auth.user && <p className="text-sm text-warning-700">{t.wrongAccount}</p>}
      <form onSubmit={(event) => void submit(event)} className="space-y-4">
        {(invitation.requiresPassword || needsLogin) && (
          <FormField
            label={invitation.requiresPassword ? d.auth.newPassword : d.auth.password}
            htmlFor="password"
          >
            <input
              id="password"
              type="password"
              className={inputClassName}
              required
              minLength={invitation.requiresPassword ? 8 : 1}
              maxLength={256}
              autoComplete={invitation.requiresPassword ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </FormField>
        )}
        {invitation.requiresPassword && (
          <FormField label={t.confirmPassword} htmlFor="confirm-password">
            <input
              id="confirm-password"
              type="password"
              required
              className={inputClassName}
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </FormField>
        )}
        {invitation.requiresPassword && (
          <label className="flex items-start gap-2 text-sm text-slate-600">
            <input
              id="accept-terms"
              type="checkbox"
              required
              checked={acceptTerms}
              onChange={(e) => setAcceptTerms(e.target.checked)}
              className="mt-1"
            />
            <span>
              {t.termsPrefix}{' '}
              <Link href="/terminos" target="_blank" className="font-medium underline">
                {t.termsLink}
              </Link>{' '}
              {t.termsJoin}{' '}
              <Link href="/privacidad" target="_blank" className="font-medium underline">
                {t.privacyLink}
              </Link>
            </span>
          </label>
        )}
        {error && (
          <p role="alert" className="text-sm text-danger-700">
            {error}
          </p>
        )}
        <Button
          type="submit"
          disabled={busy || auth.loading || (invitation.requiresPassword && !acceptTerms)}
        >
          {invitation.requiresPassword
            ? d.auth.activateButton
            : needsLogin
              ? t.signInAccept
              : t.accept}
        </Button>
      </form>
    </div>
  );
}
function ActivateContent() {
  const token = useSearchParams().get('token');
  return token ? <Invitation key={token} token={token} /> : <p role="alert">{t.invalid}</p>;
}
export default function ActivatePage() {
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-md rounded-card border border-slate-200 bg-white p-6 shadow-sm">
        <Suspense fallback={<p>{t.loading}</p>}>
          <ActivateContent />
        </Suspense>
      </div>
    </main>
  );
}
