'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@acceso/ui';
import type { MembershipSummaryDto } from '@acceso/types';
import { distinctContexts, useAuth } from '@/lib/auth-context';
import { FormField, inputClassName } from '@/components/FormField';
import { BrandMark } from '@/components/BrandMark';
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
  const [showPassword, setShowPassword] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const user = await login(email, password);
      // Multiple (role, organization) combinations are never resolved by
      // guessing (e.g. "admin wins") — see docs/security.md "First-run
      // role routing." Exactly one combination routes straight there;
      // more than one goes to an explicit choice. Platform super admin is
      // one more possible option here, independent of memberships (see
      // auth-context.tsx's isPlatformSuperAdmin doc comment) — a user with
      // both a membership and platform access still gets the explicit
      // /select-role choice, never a silent "platform wins" guess.
      const contexts = distinctContexts(user.memberships);
      const isPlatformSuperAdmin = user.platformRole === 'PLATFORM_SUPER_ADMIN';
      const totalOptions = contexts.length + (isPlatformSuperAdmin ? 1 : 0);
      if (totalOptions === 1) {
        router.push(isPlatformSuperAdmin ? '/platform' : ROLE_HOME[contexts[0]!.role]);
      } else if (totalOptions > 1) {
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
        className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8"
      >
        <div className="flex flex-col items-center text-center">
          <BrandMark size={48} />
          <h1 className="mt-4 text-xl font-bold text-slate-900">{dictionary.auth.loginTitle}</h1>
        </div>

        <div className="mt-6 flex flex-col gap-4">
          <FormField label={dictionary.auth.email} htmlFor="email">
            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              inputMode="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className={inputClassName}
            />
          </FormField>

          <FormField label={dictionary.auth.password} htmlFor="password">
            <div className="relative">
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className={`${inputClassName} w-full pr-14`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((value) => !value)}
                aria-label={
                  showPassword ? dictionary.auth.hidePassword : dictionary.auth.showPassword
                }
                aria-pressed={showPassword}
                className="absolute inset-y-0 right-0 flex items-center px-3 text-xs font-medium text-slate-500 hover:text-slate-900"
              >
                {showPassword ? dictionary.auth.hide : dictionary.auth.show}
              </button>
            </div>
          </FormField>

          {error && (
            <p role="alert" className="text-sm text-danger-600">
              {error}
            </p>
          )}

          <Button type="submit" disabled={submitting}>
            {submitting ? dictionary.auth.loginButtonLoading : dictionary.auth.loginButton}
          </Button>
        </div>
      </form>
    </main>
  );
}
