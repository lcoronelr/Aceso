'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, ChevronDown, Eye, EyeOff, LoaderCircle } from 'lucide-react';
import styles from './login.module.css';
import type { MembershipSummaryDto } from '@acceso/types';
import { distinctContexts, useAuth } from '@/lib/auth-context';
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
    if (submitting) return;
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
    <main className={styles.page}>
      <header className={styles.wordmark}>
        <BrandMark size={30} />
        <span>Acceso</span>
      </header>
      <div className={styles.layout}>
        <section className={styles.introduction} aria-labelledby="login-introduction">
          <p className={styles.eyebrow}>{dictionary.auth.loginEyebrow}</p>
          <h2 id="login-introduction" className={styles.headline}>
            {dictionary.auth.loginHeadline}
            <br />
            <span>{dictionary.auth.loginHeadlineAccent}</span>
          </h2>
          <div className={styles.sculpture} aria-hidden="true">
            <div className={styles.halo} />
            <div className={styles.plinth} />
            <div className={styles.arch}>
              <div className={styles.door} />
              <div className={styles.handle} />
            </div>
            <div className={styles.glassTile}>
              <BrandMark size={38} />
              <span className={styles.tileLine} />
              <span className={styles.tileDot} />
            </div>
          </div>
          <p className={styles.caption}>{dictionary.auth.loginCaption}</p>
        </section>
        <section className={styles.formPanel} aria-labelledby="login-heading">
          <div className={styles.appIcon}>
            <BrandMark size={56} />
          </div>
          <h1 id="login-heading" className={styles.formTitle}>
            {dictionary.auth.loginWelcome}
          </h1>
          <p className={styles.subtitle}>{dictionary.auth.loginSubtitle}</p>
          <form
            onSubmit={(event) => void handleSubmit(event)}
            className={styles.form}
            aria-busy={submitting}
          >
            <div className={styles.field}>
              <label htmlFor="email">{dictionary.auth.email}</label>
              <input
                id="email"
                name="email"
                type="email"
                required
                autoComplete="username"
                inputMode="email"
                autoCapitalize="none"
                spellCheck={false}
                placeholder={dictionary.auth.loginEmailPlaceholder}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                readOnly={submitting}
                aria-describedby={error ? 'login-error' : undefined}
              />
            </div>
            <div className={styles.field}>
              <label htmlFor="password">{dictionary.auth.password}</label>
              <div className={styles.passwordWrap}>
                <input
                  id="password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  placeholder={dictionary.auth.password}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  readOnly={submitting}
                  aria-describedby={error ? 'login-error' : undefined}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                  aria-label={
                    showPassword ? dictionary.auth.hidePassword : dictionary.auth.showPassword
                  }
                  aria-pressed={showPassword}
                  className={styles.passwordToggle}
                >
                  {showPassword ? (
                    <EyeOff size={19} aria-hidden="true" />
                  ) : (
                    <Eye size={19} aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
            {error && (
              <p id="login-error" role="alert" className={styles.error}>
                {error}
              </p>
            )}
            <button type="submit" disabled={submitting} className={styles.submit}>
              {submitting ? (
                <LoaderCircle size={18} className={styles.spinner} aria-hidden="true" />
              ) : null}
              {submitting ? dictionary.auth.loginButtonLoading : dictionary.auth.loginButton}
              {!submitting && <ArrowRight size={18} aria-hidden="true" />}
            </button>
          </form>
          <Link href="/forgot-password" className={styles.forgot}>
            {dictionary.passwordReset.forgotLink}
          </Link>
          <details className={styles.help}>
            <summary>
              {dictionary.auth.loginHelpTitle}
              <ChevronDown size={15} aria-hidden="true" />
            </summary>
            <p>{dictionary.auth.loginHelpBody}</p>
          </details>
        </section>
      </div>
      <footer className={styles.footer}>
        Acceso<span aria-hidden="true">·</span>
        {dictionary.auth.loginFooter}
      </footer>
    </main>
  );
}
