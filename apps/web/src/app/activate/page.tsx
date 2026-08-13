'use client';

import { Suspense, useState, type FormEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Button } from '@acceso/ui';
import { activateAccount } from '@/lib/resources';
import { ApiError } from '@/lib/api';
import { FormField, inputClassName } from '@/components/FormField';
import { getDictionary } from '@/i18n/get-dictionary';

const dictionary = getDictionary();

function ActivateForm({ onSuccessChange }: { onSuccessChange: (success: boolean) => void }) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const token = searchParams.get('token');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  if (!token) {
    return <p className="text-sm text-red-600">{dictionary.auth.invalidActivationLink}</p>;
  }

  if (success) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-sm text-green-700">{dictionary.auth.activateSuccess}</p>
        <Button type="button" onClick={() => router.push('/login')}>
          {dictionary.auth.goToLoginButton}
        </Button>
      </div>
    );
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await activateAccount(token as string, password);
      setSuccess(true);
      onSuccessChange(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : dictionary.auth.activateError);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-4">
      <FormField label={dictionary.auth.newPassword} htmlFor="password">
        <input
          id="password"
          type="password"
          required
          minLength={8}
          autoComplete="new-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className={inputClassName}
        />
      </FormField>

      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}

      <Button type="submit" disabled={submitting}>
        {dictionary.auth.activateButton}
      </Button>
    </form>
  );
}

export default function ActivatePage() {
  const [activated, setActivated] = useState(false);

  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-sm rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-bold text-slate-900">{dictionary.auth.activateTitle}</h1>
        <p className="mt-1 text-sm text-slate-600">{dictionary.auth.activateDescription}</p>
        <div className="mt-6">
          <Suspense fallback={null}>
            <ActivateForm onSuccessChange={setActivated} />
          </Suspense>
        </div>
        {!activated && (
          <p className="mt-4 text-center text-sm">
            <Link href="/login" className="text-slate-600 underline">
              {dictionary.auth.goToLoginButton}
            </Link>
          </p>
        )}
      </div>
    </main>
  );
}
