'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@acceso/ui';
import type { CreateInvitationResponseDto, MyUnitDto } from '@acceso/types';
import { getMyUnits, createInvitation } from '@/lib/resources';
import { getErrorMessage } from '@/lib/error-messages';
import { zonedTimeToUtcIso } from '@/lib/timezone';
import { FormField, inputClassName } from '@/components/FormField';
import { LoadingState, ErrorState } from '@/components/PageStates';
import { InvitationDetailCard } from '@/components/InvitationDetailCard';
import { DayOfWeekPicker } from '@/components/DayOfWeekPicker';
import { getDictionary } from '@/i18n/get-dictionary';

const dictionary = getDictionary();
const t = dictionary.resident.newInvitation;

function defaultDateTimeLocal(hoursFromNow: number): string {
  const date = new Date(Date.now() + hoursFromNow * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export default function NewInvitationPage() {
  const [units, setUnits] = useState<MyUnitDto[] | null>(null);
  const [loadError, setLoadError] = useState(false);

  const [unitId, setUnitId] = useState('');
  const [visitorName, setVisitorName] = useState('');
  const [visitorPhone, setVisitorPhone] = useState('');
  const [vehiclePlate, setVehiclePlate] = useState('');
  const [type, setType] = useState<'SINGLE_USE' | 'DAY_PASS' | 'RECURRING'>('SINGLE_USE');
  const [validFrom, setValidFrom] = useState(defaultDateTimeLocal(1));
  const [validUntil, setValidUntil] = useState(defaultDateTimeLocal(2));
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>([]);
  const [startTime, setStartTime] = useState('08:00');
  const [endTime, setEndTime] = useState('18:00');
  const [maxVisits, setMaxVisits] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreateInvitationResponseDto | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const myUnits = await getMyUnits();
        setUnits(myUnits);
        if (myUnits.length > 0) setUnitId(myUnits[0]!.unitId);
      } catch {
        setLoadError(true);
      }
    })();
  }, []);

  const selectedUnit = units?.find((unit) => unit.unitId === unitId) ?? null;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (!selectedUnit) return;
    setSubmitting(true);
    try {
      const timeZone = selectedUnit.organizationTimezone;
      const response = await createInvitation({
        unitId: selectedUnit.unitId,
        visitorName,
        visitorPhone: visitorPhone || undefined,
        vehiclePlate: vehiclePlate || undefined,
        type,
        validFrom: zonedTimeToUtcIso(validFrom, timeZone),
        validUntil: zonedTimeToUtcIso(validUntil, timeZone),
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

  if (created) {
    return (
      <div>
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
    <div>
      <h1 className="text-2xl font-bold text-slate-900">{t.title}</h1>

      <form
        onSubmit={(event) => void handleSubmit(event)}
        className="mt-6 flex max-w-lg flex-col gap-4"
      >
        <FormField label={t.unitLabel} htmlFor="unitId">
          <select
            id="unitId"
            required
            value={unitId}
            onChange={(event) => setUnitId(event.target.value)}
            className={inputClassName}
          >
            {units.map((unit) => (
              <option key={unit.unitId} value={unit.unitId}>
                {unit.displayName}
              </option>
            ))}
          </select>
        </FormField>

        <FormField label={t.visitorNameLabel} htmlFor="visitorName">
          <input
            id="visitorName"
            required
            value={visitorName}
            onChange={(event) => setVisitorName(event.target.value)}
            className={inputClassName}
          />
        </FormField>

        <FormField label={t.visitorPhoneLabel} htmlFor="visitorPhone">
          <input
            id="visitorPhone"
            value={visitorPhone}
            onChange={(event) => setVisitorPhone(event.target.value)}
            className={inputClassName}
          />
        </FormField>

        <FormField label={t.vehiclePlateLabel} htmlFor="vehiclePlate">
          <input
            id="vehiclePlate"
            value={vehiclePlate}
            onChange={(event) => setVehiclePlate(event.target.value)}
            className={inputClassName}
          />
        </FormField>

        <FormField label={t.typeLabel} htmlFor="type">
          <select
            id="type"
            value={type}
            onChange={(event) =>
              setType(event.target.value as 'SINGLE_USE' | 'DAY_PASS' | 'RECURRING')
            }
            className={inputClassName}
          >
            <option value="SINGLE_USE">{t.typeSingleUse}</option>
            <option value="DAY_PASS">{t.typeDayPass}</option>
            <option value="RECURRING">{t.typeRecurring}</option>
          </select>
        </FormField>

        {type === 'RECURRING' && <p className="text-xs text-slate-500">{t.recurringRangeHint}</p>}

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
                value={maxVisits}
                onChange={(event) => setMaxVisits(event.target.value)}
                className={inputClassName}
              />
            </FormField>
          </>
        )}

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
            {t.submitButton}
          </Button>
        </div>
      </form>
    </div>
  );
}
