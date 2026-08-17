'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@acceso/ui';
import type { MembershipSummaryDto } from '@acceso/types';
import { distinctContexts, useAuth } from '@/lib/auth-context';
import { FormField, inputClassName } from '@/components/FormField';
import { getDictionary } from '@/i18n/get-dictionary';

const dictionary = getDictionary();

const ROLE_HOME: Record<MembershipSummaryDto['role'], string> = {
  ORGANIZATION_ADMIN: '/admin',
  RESIDENT: '/resident',
  SECURITY_GUARD: '/security',
};

export default function LoginPage() {
  const { login } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const user = await login(email, password);
      // Multiple (role, organization) combinations are never resolved by
      // guessing (e.g. "admin wins") — see docs/security.md "First-run
      // role routing." Exactly one combination routes straight there;
      // more than one goes to an explicit choice.
      const contexts = distinctContexts(user.memberships);
      if (contexts.length === 1) {
        router.push(ROLE_HOME[contexts[0]!.role]);
      } else if (contexts.length > 1) {
        router.push('/select-role');
      } else {
        router.push('/login');
      }
    } catch {
      setError(dictionary.auth.loginError);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <form
        onSubmit={(event) => void handleSubmit(event)}
        className="w-full max-w-sm rounded-lg border border-slate-200 bg-white p-6 shadow-sm"
      >
        <h1 className="text-xl font-bold text-slate-900">{dictionary.auth.loginTitle}</h1>

        <div className="mt-6 flex flex-col gap-4">
          <FormField label={dictionary.auth.email} htmlFor="email">
            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className={inputClassName}
            />
          </FormField>

          <FormField label={dictionary.auth.password} htmlFor="password">
            <input
              id="password"
              type="password"
              required
              autoComplete="current-password"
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
            {dictionary.auth.loginButton}
          </Button>
        </div>
      </form>
    </main>
  );
}
