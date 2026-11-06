'use client';
import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Button } from '@acceso/ui';
import { requestPasswordReset } from '@/lib/resources';
import { getErrorMessage } from '@/lib/error-messages';
import { FormField, inputClassName } from '@/components/FormField';
import { getDictionary } from '@/i18n/get-dictionary';
const d = getDictionary();
const t = d.passwordReset;

/**
 * Shows the same confirmation whether or not the address has an account
 * (the API answers identically), so this page reveals nothing either.
 */
export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await requestPasswordReset(email.trim());
      setSent(true);
    } catch (err) {
      setError(getErrorMessage(err, d));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-md space-y-5 rounded-card border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-2xl font-semibold">{t.requestTitle}</h1>
        {sent ? (
          <>
            <p role="status" className="text-sm text-slate-700">
              {t.requestSent}
            </p>
            <p className="text-sm text-slate-500">{t.notActivatedHint}</p>
            <Button
              variant="secondary"
              onClick={() => {
                setSent(false);
                setEmail('');
              }}
            >
              {t.requestAgain}
            </Button>
          </>
        ) : (
          <form onSubmit={(event) => void submit(event)} className="space-y-4">
            <p className="text-sm text-slate-600">{t.requestHelp}</p>
            <FormField label={d.auth.email} htmlFor="email">
              <input
                id="email"
                type="email"
                required
                maxLength={254}
                autoComplete="email"
                className={inputClassName}
                placeholder={d.auth.loginEmailPlaceholder}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </FormField>
            {error && (
              <p role="alert" className="text-sm text-danger-700">
                {error}
              </p>
            )}
            <Button type="submit" disabled={busy}>
              {busy ? t.requestBusy : t.requestButton}
            </Button>
          </form>
        )}
        <Link href="/login" className="block text-sm font-medium underline">
          {t.backToLogin}
        </Link>
      </div>
    </main>
  );
}
