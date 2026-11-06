'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@acceso/ui';
import type { CreateInvitationResponseDto, MyUnitDto } from '@acceso/types';
import { getMyUnits, createInvitation } from '@/lib/resources';
import { getErrorMessage } from '@/lib/error-messages';
import { toDateTimeInput, zonedTimeToUtcIso } from '@/lib/timezone';
import { formatWindow, presetWindow, type WindowPreset } from '@/lib/invitation-window';
import { FormField, inputClassName } from '@/components/FormField';
import { LoadingState, ErrorState } from '@/components/PageStates';
import { InvitationDetailCard } from '@/components/InvitationDetailCard';
import { DayOfWeekPicker } from '@/components/DayOfWeekPicker';
import { formatRecurrenceSchedule } from '@/lib/recurrence';
import { getDictionary } from '@/i18n/get-dictionary';

const dictionary = getDictionary();
const t = dictionary.resident.newInvitation;

export default function NewInvitationPage() {
  const [units, setUnits] = useState<MyUnitDto[] | null>(null);
  const [loadError, setLoadError] = useState(false);

  const [unitId, setUnitId] = useState('');
  const [visitorName, setVisitorName] = useState('');
  const [visitorPhone, setVisitorPhone] = useState('');
  const [vehiclePlate, setVehiclePlate] = useState('');
  const [type, setType] = useState<'SINGLE_USE' | 'DAY_PASS' | 'RECURRING'>('SINGLE_USE');
  const [validFrom, setValidFrom] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>([]);
  const [startTime, setStartTime] = useState('08:00');
  const [endTime, setEndTime] = useState('18:00');
  const [maxVisits, setMaxVisits] = useState('');
  // A normal visit today is the default; custom dates are opt-in.
  const [when, setWhen] = useState<WindowPreset | 'custom'>('today');
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreateInvitationResponseDto | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const myUnits = await getMyUnits();
        setUnits(myUnits);
        if (myUnits.length > 0) {
          const unit = myUnits[0]!;
          setUnitId(unit.unitId);
          applyPreset('today', unit);
        }
      } catch {
        setLoadError(true);
      }
    })();
  }, []);

  const selectedUnit = units?.find((unit) => unit.unitId === unitId) ?? null;
  const policy = selectedUnit?.invitationPolicy;

  function applyPreset(preset: WindowPreset, unit: MyUnitDto) {
    const window = presetWindow(
      preset,
      new Date(),
      unit.organizationTimezone,
      unit.invitationPolicy.maxInvitationDurationHours,
    );
    setValidFrom(window.validFrom);
    setValidUntil(window.validUntil);
  }

  function chooseWhen(next: WindowPreset | 'custom') {
    setWhen(next);
    // "Custom" starts from whatever was selected, so the fields are never empty.
    if (next !== 'custom' && selectedUnit) applyPreset(next, selectedUnit);
  }

  function chooseType(next: 'SINGLE_USE' | 'DAY_PASS' | 'RECURRING') {
    setType(next);
    // A recurring schedule needs an explicit date range.
    if (next === 'RECURRING') setWhen('custom');
  }

  function startRecurring() {
    setOptionsOpen(true);
    chooseType('RECURRING');
  }

  function chooseWindow(hoursFromNow: number) {
    if (!selectedUnit) return;
    const start = new Date(Date.now() + hoursFromNow * 60 * 60 * 1000);
    setValidFrom(toDateTimeInput(start, selectedUnit.organizationTimezone));
    setValidUntil(
      toDateTimeInput(
        new Date(start.getTime() + 2 * 60 * 60 * 1000),
        selectedUnit.organizationTimezone,
      ),
    );
  }

  function changeUnit(nextId: string) {
    const next = units?.find((unit) => unit.unitId === nextId);
    if (
      selectedUnit &&
      next &&
      selectedUnit.organizationTimezone !== next.organizationTimezone &&
      validFrom &&
      validUntil
    ) {
      setValidFrom(
        toDateTimeInput(
          new Date(zonedTimeToUtcIso(validFrom, selectedUnit.organizationTimezone)),
          next.organizationTimezone,
        ),
      );
      setValidUntil(
        toDateTimeInput(
          new Date(zonedTimeToUtcIso(validUntil, selectedUnit.organizationTimezone)),
          next.organizationTimezone,
        ),
      );
    }
    setUnitId(nextId);
  }

  function summaryWindow(timeZone: string): string {
    try {
      return formatWindow(
        zonedTimeToUtcIso(validFrom, timeZone),
        zonedTimeToUtcIso(validUntil, timeZone),
        timeZone,
      );
    } catch {
      return '';
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (!selectedUnit || submitting) return;
    setSubmitting(true);
    try {
      const timeZone = selectedUnit.organizationTimezone;
      // "Today" starts now: recompute at submit so a form left open for a
      // while never sends a start time the API considers in the past.
      const window =
        when === 'custom'
          ? { validFrom, validUntil }
          : presetWindow(
              when,
              new Date(),
              timeZone,
              selectedUnit.invitationPolicy.maxInvitationDurationHours,
            );
      const start = zonedTimeToUtcIso(window.validFrom, timeZone);
      const end = zonedTimeToUtcIso(window.validUntil, timeZone);
      if (new Date(end) <= new Date(start)) {
        setError(dictionary.experience.invalidDates);
        return;
      }
      const response = await createInvitation({
        unitId: selectedUnit.unitId,
        visitorName,
        visitorPhone: visitorPhone || undefined,
        vehiclePlate: vehiclePlate || undefined,
        type,
        validFrom: start,
        validUntil: end,
        recurrence:
          type === 'RECURRING'
            ? {
                daysOfWeek,
                startTime,
                endTime,
                maxVisits: maxVisits ? Number(maxVisits) : undefined,
              }
            : undefined,
      });
      setCreated(response);
    } catch (err) {
      setError(getErrorMessage(err, dictionary));
    } finally {
      setSubmitting(false);
    }
  }

  if (loadError) {
    return (
      <ErrorState
        title={dictionary.resident.common.errorTitle}
        retryLabel={dictionary.resident.common.errorRetry}
        onRetry={() => window.location.reload()}
      />
    );
  }

  if (!units) {
    return <LoadingState label={dictionary.resident.common.loading} />;
  }

  if (units.length === 0) {
    return (
      <div className="mx-auto w-full max-w-xl rounded-card border border-slate-200 bg-white p-6">
        <h1 className="text-xl font-semibold">{dictionary.experience.noUnits}</h1>
        <p className="mt-3 text-sm leading-6 text-slate-500">{dictionary.experience.noUnitsBody}</p>
      </div>
    );
  }

  if (created) {
    return (
      <div className="mx-auto w-full max-w-xl">
        <Link
          href="/resident/invitations"
          className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700 hover:underline"
        >
          <ArrowLeft size={16} /> {dictionary.resident.invitations.backToList}
        </Link>
        <h1 className="mt-2 text-2xl font-bold text-slate-900">{t.title}</h1>
        <div className="mt-4">
          <InvitationDetailCard
            invitation={created.invitation}
            shareUrl={created.shareUrl}
            timeZone={created.invitation.organizationTimezone}
            onRevoked={(updated) => setCreated({ ...created, invitation: updated })}
          />
        </div>
      </div>
    );
  }

  return (
    // One centered column for the heading and form; full width on phones.
    <div className="mx-auto w-full max-w-xl">
      <h1 className="text-2xl font-bold text-slate-900">{t.title}</h1>

      <form
        onSubmit={(event) => void handleSubmit(event)}
        className="mt-6 flex w-full flex-col gap-5 rounded-card border border-slate-200 bg-white p-5 sm:p-8"
      >
        {units.length === 1 ? (
          <div>
            <p className="text-sm font-medium text-slate-700">{t.unitLabel}</p>
            <p className="mt-1 text-base font-semibold text-slate-900">{units[0]!.displayName}</p>
          </div>
        ) : (
          <FormField label={t.unitLabel} htmlFor="unitId">
            <select
              id="unitId"
              required
              value={unitId}
              onChange={(event) => changeUnit(event.target.value)}
              className={inputClassName}
            >
              {units.map((unit) => (
                <option key={unit.unitId} value={unit.unitId}>
                  {unit.displayName}
                </option>
              ))}
            </select>
          </FormField>
        )}

        <FormField label={t.visitorNameLabel} htmlFor="visitorName">
          <input
            id="visitorName"
            maxLength={200}
            required
            autoComplete="off"
            value={visitorName}
            onChange={(event) => setVisitorName(event.target.value)}
            className={inputClassName}
          />
        </FormField>

        {type !== 'RECURRING' && (
          <fieldset>
            <legend className="text-sm font-medium text-slate-700">{t.whenLabel}</legend>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {(
                [
                  ['today', t.whenToday],
                  ...(policy && policy.maxFutureInvitationDays >= 1
                    ? ([['tomorrow', t.whenTomorrow]] as const)
                    : []),
                  ['custom', t.whenCustom],
                ] as const
              ).map(([value, label]) => (
                <label
                  key={value}
                  className={`flex min-h-11 cursor-pointer items-center justify-center rounded-control border px-3 text-sm font-medium focus-within:ring-2 focus-within:ring-slate-900 ${
                    when === value
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-300 bg-white text-slate-800'
                  }`}
                >
                  <input
                    type="radio"
                    name="when"
                    value={value}
                    checked={when === value}
                    onChange={() => chooseWhen(value)}
                    className="sr-only"
                  />
                  {label}
                </label>
              ))}
            </div>
            <button
              type="button"
              onClick={startRecurring}
              className="mt-3 text-sm font-medium text-slate-700 underline underline-offset-2"
              hidden={!policy?.allowRecurringAccess}
            >
              {t.recurringShortcut}
            </button>
          </fieldset>
        )}

        {when === 'custom' && (
          <>
            <p className="text-xs text-slate-500">
              {dictionary.experience.newInvitationHint}{' '}
              <span className="font-medium">{selectedUnit?.organizationTimezone}</span>
              {policy && type !== 'RECURRING' && (
                <>
                  {' '}
                  {t.maxDurationHint.replace('{hours}', String(policy.maxInvitationDurationHours))}
                </>
              )}
            </p>
            {type !== 'RECURRING' && (
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="secondary" onClick={() => chooseWindow(0)}>
                  {dictionary.experience.now}
                </Button>
                <Button type="button" variant="secondary" onClick={() => chooseWindow(1)}>
                  {dictionary.experience.later}
                </Button>
              </div>
            )}

            {type === 'RECURRING' && (
              <p className="text-xs text-slate-500">{t.recurringRangeHint}</p>
            )}

            <FormField label={t.validFromLabel} htmlFor="validFrom">
              <input
                id="validFrom"
                type="datetime-local"
                required
                value={validFrom}
                onChange={(event) => setValidFrom(event.target.value)}
                className={inputClassName}
              />
            </FormField>

            <FormField label={t.validUntilLabel} htmlFor="validUntil">
              <input
                id="validUntil"
                type="datetime-local"
                required
                value={validUntil}
                onChange={(event) => setValidUntil(event.target.value)}
                className={inputClassName}
              />
            </FormField>
          </>
        )}

        {type === 'RECURRING' && (
          <>
            <FormField label={t.daysOfWeekLabel} htmlFor="daysOfWeek">
              <DayOfWeekPicker
                labels={dictionary.shared.daysOfWeekShort}
                selected={daysOfWeek}
                onChange={setDaysOfWeek}
              />
            </FormField>

            <FormField label={t.startTimeLabel} htmlFor="startTime">
              <input
                id="startTime"
                type="time"
                required
                value={startTime}
                onChange={(event) => setStartTime(event.target.value)}
                className={inputClassName}
              />
            </FormField>

            <FormField label={t.endTimeLabel} htmlFor="endTime">
              <input
                id="endTime"
                type="time"
                required
                value={endTime}
                onChange={(event) => setEndTime(event.target.value)}
                className={inputClassName}
              />
            </FormField>

            <FormField label={t.maxVisitsLabel} htmlFor="maxVisits">
              <input
                id="maxVisits"
                type="number"
                min={1}
                max={policy?.maxRecurringVisitsCap}
                value={maxVisits}
                onChange={(event) => setMaxVisits(event.target.value)}
                className={inputClassName}
              />
            </FormField>

            <button
              type="button"
              onClick={() => {
                chooseType('SINGLE_USE');
                chooseWhen('today');
              }}
              className="self-start text-sm font-medium text-slate-700 underline underline-offset-2"
            >
              {t.changeToOneVisit}
            </button>
          </>
        )}

        {selectedUnit && validFrom && validUntil && (
          <section
            aria-labelledby="invitation-summary"
            className="rounded-control border border-slate-200 bg-slate-50 p-4 text-sm"
          >
            <h2 id="invitation-summary" className="font-medium text-slate-700">
              {t.summaryLabel}
            </h2>
            <p className="mt-1 font-semibold text-slate-900">
              {selectedUnit.displayName}
              {visitorName.trim() && <> · {visitorName.trim()}</>}
            </p>
            {type === 'RECURRING' && daysOfWeek.length > 0 && (
              <p className="mt-1 font-medium text-slate-900">
                {formatRecurrenceSchedule(
                  { daysOfWeek, startTime, endTime, maxVisits: null },
                  dictionary.shared.daysOfWeekShort,
                )}
              </p>
            )}
            <p className="mt-1 text-slate-700">
              {summaryWindow(selectedUnit.organizationTimezone)}
            </p>
            <p className="mt-1 text-slate-600">
              {type === 'SINGLE_USE'
                ? dictionary.experience.singleUseHint
                : type === 'DAY_PASS'
                  ? dictionary.experience.dayPassHint
                  : dictionary.experience.recurringHint}
            </p>
          </section>
        )}

        <details
          open={optionsOpen}
          onToggle={(event) => setOptionsOpen(event.currentTarget.open)}
          className="rounded-control border border-slate-200 p-4"
        >
          <summary className="cursor-pointer text-sm font-medium text-slate-700">
            {t.moreOptions}
          </summary>
          <p className="mt-2 text-xs text-slate-500">{t.moreOptionsHint}</p>
          <div className="mt-4 flex flex-col gap-4">
            <FormField label={t.typeLabel} htmlFor="type">
              <select
                id="type"
                value={type}
                onChange={(event) =>
                  chooseType(event.target.value as 'SINGLE_USE' | 'DAY_PASS' | 'RECURRING')
                }
                className={inputClassName}
              >
                <option value="SINGLE_USE">{t.typeSingleUse}</option>
                {policy?.allowDayPass && <option value="DAY_PASS">{t.typeDayPass}</option>}
                {policy?.allowRecurringAccess && (
                  <option value="RECURRING">{t.typeRecurring}</option>
                )}
              </select>
            </FormField>

            <FormField label={t.visitorPhoneLabel} htmlFor="visitorPhone">
              <input
                id="visitorPhone"
                type="tel"
                autoComplete="off"
                value={visitorPhone}
                onChange={(event) => setVisitorPhone(event.target.value)}
                className={inputClassName}
              />
            </FormField>

            {policy?.allowResidentVehiclePlate && (
              <FormField label={t.vehiclePlateLabel} htmlFor="vehiclePlate">
                <input
                  id="vehiclePlate"
                  autoComplete="off"
                  value={vehiclePlate}
                  onChange={(event) => setVehiclePlate(event.target.value)}
                  className={inputClassName}
                />
              </FormField>
            )}
          </div>
        </details>

        {error && (
          <p role="alert" className="text-sm text-danger-600">
            {error}
          </p>
        )}

        <div className="flex gap-3">
          <Link
            href="/resident/invitations"
            className="inline-flex items-center justify-center rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50"
          >
            {t.cancelButton}
          </Link>
          <Button
            type="submit"
            disabled={
              submitting || !selectedUnit || (type === 'RECURRING' && daysOfWeek.length === 0)
            }
          >
            {submitting ? dictionary.experience.creating : t.submitButton}
          </Button>
        </div>
      </form>
    </div>
  );
}
