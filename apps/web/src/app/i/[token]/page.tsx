'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { Button } from '@acceso/ui';
import type {
  DocumentType,
  RegisterVisitorResponseDto,
  TokenResolveResponseDto,
} from '@acceso/types';
import { registerVisitor, resolveInvitationToken } from '@/lib/resources';
import { getErrorMessage } from '@/lib/error-messages';
import { formatInTimeZone } from '@/lib/timezone';
import { formatRecurrenceSchedule } from '@/lib/recurrence';
import { FormField, inputClassName } from '@/components/FormField';
import { ErrorState } from '@/components/PageStates';
import { getDictionary } from '@/i18n/get-dictionary';

const dictionary = getDictionary();
const t = dictionary.invitationLookup;
const tr = dictionary.registration;

function lookupCopyFor(state: TokenResolveResponseDto['state']): { title: string; body: string } {
  switch (state) {
    case 'VALID':
      return { title: t.validTitle, body: t.validBody };
    case 'NOT_ACTIVE_YET':
      return { title: t.notActiveYetTitle, body: t.notActiveYetBody };
    case 'EXPIRED':
      return { title: t.expiredTitle, body: t.expiredBody };
    case 'REVOKED':
      return { title: t.revokedTitle, body: t.revokedBody };
    case 'REGISTERED':
      return { title: t.registeredTitle, body: t.registeredBody };
    case 'INVALID':
      return { title: t.invalidTitle, body: t.invalidBody };
  }
}

export default function InvitationLookupPage() {
  const params = useParams<{ token: string }>();
  const router = useRouter();
  const [result, setResult] = useState<TokenResolveResponseDto | null>(null);
  const [registered, setRegistered] = useState<RegisterVisitorResponseDto | null>(null);

  const [fullName, setFullName] = useState('');
  const [documentType, setDocumentType] = useState<DocumentType | ''>('');
  const [documentNumber, setDocumentNumber] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [phone, setPhone] = useState('');
  const [vehiclePlate, setVehiclePlate] = useState('');
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    resolveInvitationToken(params.token)
      .then((response) => {
        if (cancelled) return;
        setResult(response);
        setLoadError(false);
        // Prefill what the resident already entered; the visitor can correct it.
        if (response.visitorName) setFullName((current) => current || response.visitorName!);
        if (response.vehiclePlate) setVehiclePlate((current) => current || response.vehiclePlate!);
        if (response.visitorPhone) setPhone((current) => current || response.visitorPhone!);
      })
      .catch(() => {
        // An unknown link resolves to state INVALID; a thrown error is a
        // connection or server problem, which must not read as "invalid".
        if (!cancelled) setLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [params.token, attempt]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!consentAccepted) return;
    setError(null);
    setSubmitting(true);
    try {
      const response = await registerVisitor(params.token, {
        fullName,
        documentType: documentType || undefined,
        documentNumber: documentType ? documentNumber : undefined,
        dateOfBirth: dateOfBirth || undefined,
        phone: phone || undefined,
        vehiclePlate: vehiclePlate || undefined,
        consentAccepted: true,
      });
      setRegistered(response);
      const passPath = new URL(response.passUrl).pathname;
      router.push(passPath);
    } catch (err) {
      setError(getErrorMessage(err, dictionary));
    } finally {
      setSubmitting(false);
    }
  }

  const registration = result?.registration;
  const canRegister = result?.state === 'VALID' || result?.state === 'NOT_ACTIVE_YET';

  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-bold text-slate-900">{t.title}</h1>

        {loadError && !result && (
          <div className="mt-4">
            <ErrorState
              title={dictionary.experience.invitationLoadError}
              retryLabel={dictionary.experience.retry}
              onRetry={() => {
                setLoadError(false);
                setAttempt((value) => value + 1);
              }}
            />
          </div>
        )}

        {!result && !loadError && <p className="mt-4 text-sm text-slate-500">{t.loading}</p>}

        {result && !canRegister && (
          <div className="mt-4">
            <p className="text-lg font-semibold text-slate-900">
              {lookupCopyFor(result.state).title}
            </p>
            <p className="mt-1 text-sm text-slate-600">{lookupCopyFor(result.state).body}</p>
          </div>
        )}

        {result && canRegister && !registered && (
          <div className="mt-4">
            <dl className="flex flex-col gap-2 border-b border-slate-100 pb-4 text-sm">
              <div className="flex justify-between">
                <dt className="text-slate-500">{t.organization}</dt>
                <dd className="font-medium text-slate-900">{result.organizationName}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">{t.unit}</dt>
                <dd className="font-medium text-slate-900">{result.unitLabel}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="shrink-0 text-slate-500">{t.validity}</dt>
                <dd className="text-right font-medium text-slate-900">
                  {formatInTimeZone(result.validFrom!, result.organizationTimezone!)} —{' '}
                  {formatInTimeZone(result.validUntil!, result.organizationTimezone!)}
                </dd>
              </div>
              {result.recurrence && (
                <div className="flex justify-between gap-4">
                  <dt className="shrink-0 text-slate-500">{t.recurrenceScheduleLabel}</dt>
                  <dd className="text-right font-medium text-slate-900">
                    {formatRecurrenceSchedule(result.recurrence, dictionary.shared.daysOfWeekShort)}
                  </dd>
                </div>
              )}
            </dl>

            <h2 className="mt-4 text-base font-semibold text-slate-900">{tr.formTitle}</h2>
            {result.visitorName && (
              <p className="mt-1 text-xs text-slate-500">
                {tr.residentNote} <span className="font-medium">{result.visitorName}</span>
              </p>
            )}

            <form
              onSubmit={(event) => void handleSubmit(event)}
              className="mt-4 flex flex-col gap-4"
            >
              <FormField label={tr.fullNameLabel} htmlFor="fullName">
                <input
                  id="fullName"
                  required
                  autoComplete="name"
                  value={fullName}
                  onChange={(event) => setFullName(event.target.value)}
                  className={inputClassName}
                />
              </FormField>

              {registration?.requireVisitorDocument && (
                <>
                  <FormField label={tr.documentTypeLabel} htmlFor="documentType">
                    <select
                      id="documentType"
                      required
                      value={documentType}
                      onChange={(event) => setDocumentType(event.target.value as DocumentType)}
                      className={inputClassName}
                    >
                      <option value="" disabled>
                        {tr.documentTypeLabel}
                      </option>
                      <option value="CEDULA">{tr.documentTypeCedula}</option>
                      <option value="PASSPORT">{tr.documentTypePassport}</option>
                      <option value="RESIDENCY_DOCUMENT">{tr.documentTypeResidency}</option>
                      <option value="OTHER">{tr.documentTypeOther}</option>
                    </select>
                  </FormField>
                  <FormField label={tr.documentNumberLabel} htmlFor="documentNumber">
                    <input
                      id="documentNumber"
                      required
                      autoComplete="off"
                      autoCapitalize="characters"
                      value={documentNumber}
                      onChange={(event) => setDocumentNumber(event.target.value)}
                      className={inputClassName}
                    />
                  </FormField>
                </>
              )}

              {registration?.requireVisitorDateOfBirth && (
                <FormField label={tr.dateOfBirthLabel} htmlFor="dateOfBirth">
                  <input
                    id="dateOfBirth"
                    type="date"
                    required
                    value={dateOfBirth}
                    onChange={(event) => setDateOfBirth(event.target.value)}
                    className={inputClassName}
                  />
                </FormField>
              )}

              {registration?.requireVisitorPhone && (
                <FormField label={tr.phoneLabel} htmlFor="phone">
                  <input
                    id="phone"
                    type="tel"
                    required
                    autoComplete="tel"
                    value={phone}
                    onChange={(event) => setPhone(event.target.value)}
                    className={inputClassName}
                  />
                </FormField>
              )}

              {registration?.allowVehiclePlate && (
                <FormField
                  label={`${tr.vehiclePlateLabel} (${tr.optional})`}
                  htmlFor="vehiclePlate"
                >
                  <input
                    id="vehiclePlate"
                    autoCapitalize="characters"
                    value={vehiclePlate}
                    onChange={(event) => setVehiclePlate(event.target.value)}
                    className={inputClassName}
                  />
                </FormField>
              )}

              <section
                aria-labelledby="privacy-notice-title"
                className="rounded-md border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-600"
              >
                <h3 id="privacy-notice-title" className="font-semibold text-slate-900">
                  {tr.noticeTitle}
                </h3>
                <ul className="mt-2 list-disc space-y-1 pl-4">
                  <li>
                    {tr.noticeResponsible}{' '}
                    <span className="font-medium text-slate-900">{result.organizationName}</span>.{' '}
                    {tr.noticeOperator}
                  </li>
                  <li>{tr.noticePurpose}</li>
                  <li>{tr.noticeVisibility}</li>
                  {registration?.requireVisitorDocument && <li>{tr.noticeDocument}</li>}
                  <li>{tr.noticeRequired}</li>
                  <li>{tr.noticeRetention}</li>
                  <li>
                    {tr.noticeRights}
                    {(result.organizationContactEmail || result.organizationContactPhone) && (
                      <>
                        {' '}
                        {tr.noticeContact}{' '}
                        <span className="font-medium text-slate-900">
                          {[result.organizationContactEmail, result.organizationContactPhone]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </>
                    )}
                  </li>
                </ul>
                <Link
                  href="/privacidad"
                  target="_blank"
                  className="mt-2 inline-block font-medium text-slate-900 underline"
                >
                  {tr.noticeFullLink}
                </Link>
              </section>

              <label className="flex items-start gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  required
                  checked={consentAccepted}
                  onChange={(event) => setConsentAccepted(event.target.checked)}
                  className="mt-0.5"
                />
                <span>{tr.consentLabel}</span>
              </label>

              {error && (
                <p role="alert" className="text-sm text-danger-600">
                  {error}
                </p>
              )}

              <Button type="submit" disabled={submitting || !consentAccepted}>
                {submitting ? tr.submitting : tr.submitButton}
              </Button>
            </form>
          </div>
        )}

        {registered && <p className="mt-4 text-sm text-slate-500">{tr.successRedirecting}</p>}
      </div>
    </main>
  );
}
