'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '@acceso/ui';
import type { GateUnitOptionDto, ManualEntryReason, PassLookupCandidateDto } from '@acceso/types';
import { listGateUnits, lookupGatePasses } from '@/lib/resources';
import { getErrorMessage } from '@/lib/error-messages';
import { formatInTimeZone } from '@/lib/timezone';
import { FormField, inputClassName } from '@/components/FormField';
import { getDictionary } from '@/i18n/get-dictionary';

const dictionary = getDictionary();
const t = dictionary.security.lookup;

export type LookupDecision = {
  accessPassId: string;
  identityCheck: 'MATCHED' | 'MISMATCH' | 'NOT_PRESENTED';
  reason: ManualEntryReason;
};

/**
 * No-QR fallback: find a pass the resident already issued (home + name),
 * then confirm with a mandatory document check. Nothing here authorizes on
 * its own; the server re-validates the pass when the guard confirms.
 */
export function PassLookupPanel({
  gateId,
  submitting,
  onDecide,
  onBack,
}: {
  gateId: string;
  submitting: boolean;
  onDecide: (decision: LookupDecision) => void;
  onBack: () => void;
}) {
  const [units, setUnits] = useState<GateUnitOptionDto[] | null>(null);
  const [unitsError, setUnitsError] = useState(false);
  const [unitId, setUnitId] = useState('');
  const [name, setName] = useState('');
  const [results, setResults] = useState<PassLookupCandidateDto[] | null>(null);
  const [selected, setSelected] = useState<PassLookupCandidateDto | null>(null);
  const [reason, setReason] = useState<ManualEntryReason>('PHONE_UNAVAILABLE');
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listGateUnits(gateId)
      .then((value) => !cancelled && setUnits(value))
      .catch(() => !cancelled && setUnitsError(true));
    return () => {
      cancelled = true;
    };
  }, [gateId]);

  async function search(event: FormEvent) {
    event.preventDefault();
    setSearching(true);
    setError(null);
    setSelected(null);
    try {
      setResults(await lookupGatePasses(gateId, { unitId, visitorName: name.trim() }));
    } catch (err) {
      setError(getErrorMessage(err, dictionary));
    } finally {
      setSearching(false);
    }
  }

  if (selected) {
    const decide = (identityCheck: LookupDecision['identityCheck']) =>
      onDecide({ accessPassId: selected.accessPassId, identityCheck, reason });
    return (
      <section className="flex flex-col gap-4 rounded-card border border-slate-200 bg-white p-5">
        <div>
          <p className="text-lg font-semibold text-slate-900">{selected.visitorName}</p>
          <p className="text-sm text-slate-600">{selected.unitLabel}</p>
        </div>
        <div className="rounded-control bg-warning-50 p-3 text-sm text-warning-900">
          <p className="font-medium">{t.documentPrompt}</p>
          <p className="mt-1 text-base font-semibold">
            {selected.document
              ? t.documentExpected
                  .replace('{type}', selected.document.type)
                  .replace('{last4}', `••••${selected.document.last4 ?? ''}`)
              : t.documentNone}
          </p>
        </div>
        <FormField label={t.reasonLabel} htmlFor="manual-reason">
          <select
            id="manual-reason"
            value={reason}
            onChange={(event) => setReason(event.target.value as ManualEntryReason)}
            className={inputClassName}
          >
            <option value="PHONE_UNAVAILABLE">{t.reasonPhone}</option>
            <option value="QR_UNREADABLE">{t.reasonQr}</option>
            <option value="OTHER">{t.reasonOther}</option>
          </select>
        </FormField>
        <Button type="button" disabled={submitting} onClick={() => decide('MATCHED')}>
          {t.confirmMatched}
        </Button>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="secondary"
            className="flex-1"
            disabled={submitting}
            onClick={() => decide('MISMATCH')}
          >
            {t.mismatch}
          </Button>
          <Button
            type="button"
            variant="secondary"
            className="flex-1"
            disabled={submitting}
            onClick={() => decide('NOT_PRESENTED')}
          >
            {t.notPresented}
          </Button>
        </div>
        <Button type="button" variant="secondary" onClick={() => setSelected(null)}>
          {t.back}
        </Button>
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-4 rounded-card border border-slate-200 bg-white p-5">
      <div>
        <h2 className="text-lg font-semibold text-slate-900">{t.title}</h2>
        <p className="mt-1 text-sm text-slate-600">{t.intro}</p>
      </div>
      {unitsError ? (
        <p role="alert" className="text-sm text-danger-700">
          {t.loadUnitsError}
        </p>
      ) : (
        <form onSubmit={(event) => void search(event)} className="flex flex-col gap-3">
          <FormField label={t.unitLabel} htmlFor="lookup-unit">
            <select
              id="lookup-unit"
              required
              value={unitId}
              onChange={(event) => setUnitId(event.target.value)}
              className={inputClassName}
            >
              <option value="" disabled>
                {t.unitPlaceholder}
              </option>
              {units?.map((unit) => (
                <option key={unit.unitId} value={unit.unitId}>
                  {unit.label}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label={t.nameLabel} htmlFor="lookup-name">
            <input
              id="lookup-name"
              required
              minLength={2}
              maxLength={100}
              autoComplete="off"
              value={name}
              onChange={(event) => setName(event.target.value)}
              className={inputClassName}
            />
          </FormField>
          <Button type="submit" disabled={searching || !unitId || name.trim().length < 2}>
            {searching ? t.searching : t.searchButton}
          </Button>
        </form>
      )}
      {error && (
        <p role="alert" className="text-sm text-danger-700">
          {error}
        </p>
      )}
      {results && results.length === 0 && (
        <p role="status" className="text-sm text-slate-700">
          {t.noResults}
        </p>
      )}
      {results && results.length > 0 && (
        <ul aria-label={t.resultsLabel} className="divide-y divide-slate-100">
          {results.map((candidate) => (
            <li
              key={candidate.accessPassId}
              className="flex items-center justify-between gap-3 py-3"
            >
              <div className="min-w-0">
                <p className="font-medium text-slate-900">{candidate.visitorName}</p>
                <p className="text-xs text-slate-500">
                  {t.validity}:{' '}
                  {formatInTimeZone(candidate.validFrom, candidate.organizationTimezone)} —{' '}
                  {formatInTimeZone(candidate.validUntil, candidate.organizationTimezone)}
                </p>
              </div>
              <Button type="button" variant="secondary" onClick={() => setSelected(candidate)}>
                {t.choose}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Button type="button" variant="secondary" onClick={onBack}>
        {t.back}
      </Button>
    </section>
  );
}
