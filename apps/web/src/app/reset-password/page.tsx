'use client';
import { Suspense, useCallback, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Button } from '@acceso/ui';
import { completePasswordReset, inspectPasswordReset } from '@/lib/resources';
import { useLiveResource } from '@/lib/use-live-resource';
import { ApiError } from '@/lib/api';
import { getErrorMessage } from '@/lib/error-messages';
import { FormField, inputClassName } from '@/components/FormField';
import { getDictionary } from '@/i18n/get-dictionary';
const d = getDictionary();
const t = d.passwordReset;

function InvalidLink() {
  return (
    <div className="space-y-4">
      <p role="alert" className="text-sm text-danger-700">
        {t.invalidLink}
      </p>
      <Link href="/forgot-password" className="block text-sm font-medium underline">
        {t.requestNewLink}
      </Link>
    </div>
  );
}

function ResetForm({ token }: { token: string }) {
  const [invalid, setInvalid] = useState(false);
  const load = useCallback(async () => {
    try {
      return await inspectPasswordReset(token);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'AUTH_PASSWORD_RESET_TOKEN_INVALID')
        setInvalid(true);
      throw err;
    }
  }, [token]);
  const resource = useLiveResource(load);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (password !== confirm) {
      setError(d.onboarding.passwordMismatch);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await completePasswordReset(token, password);
      setDone(true);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'AUTH_PASSWORD_RESET_TOKEN_INVALID')
        setInvalid(true);
      else setError(getErrorMessage(err, d));
    } finally {
      setBusy(false);
    }
  }

  if (done)
    return (
      <div className="space-y-4">
        <p role="status" className="text-sm text-slate-700">
          {t.resetSuccess}
        </p>
        <Link
          href="/login"
          className="inline-block rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white"
        >
          {d.auth.goToLoginButton}
        </Link>
      </div>
    );
  if (invalid) return <InvalidLink />;
  if (!resource.data)
    return resource.error ? (
      <div className="space-y-4">
        <p role="alert">{d.onboarding.networkError}</p>
        <Button onClick={resource.refresh}>{d.experience.retry}</Button>
      </div>
    ) : (
      <p role="status">{t.loading}</p>
    );

  return (
    <form onSubmit={(event) => void submit(event)} className="space-y-4">
      <p className="break-all text-sm font-medium">{resource.data.email}</p>
      <p className="text-sm text-slate-600">{t.resetHelp}</p>
      {/* Lets password managers attach the new password to the right account. */}
      <input type="hidden" autoComplete="username" value={resource.data.email} readOnly />
      <FormField label={d.auth.newPassword} htmlFor="password">
        <input
          id="password"
          type="password"
          required
          minLength={8}
          maxLength={256}
          autoComplete="new-password"
          className={inputClassName}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </FormField>
      <FormField label={d.onboarding.confirmPassword} htmlFor="confirm-password">
        <input
          id="confirm-password"
          type="password"
          required
          autoComplete="new-password"
          className={inputClassName}
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
        />
      </FormField>
      {error && (
        <p role="alert" className="text-sm text-danger-700">
          {error}
        </p>
      )}
      <Button type="submit" disabled={busy}>
        {busy ? t.resetBusy : t.resetButton}
      </Button>
    </form>
  );
}

function ResetContent() {
  const token = useSearchParams().get('token');
  return token ? <ResetForm key={token} token={token} /> : <InvalidLink />;
}

export default function ResetPasswordPage() {
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-md space-y-5 rounded-card border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-2xl font-semibold">{t.resetTitle}</h1>
        <Suspense fallback={<p role="status">{t.loading}</p>}>
          <ResetContent />
        </Suspense>
      </div>
    </main>
  );
}
