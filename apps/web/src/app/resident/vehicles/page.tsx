'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '@acceso/ui';
import type { MyUnitDto, MyVehicleDto } from '@acceso/types';
import { getMyUnits, getMyVehicles, registerMyVehicle } from '@/lib/resources';
import { getErrorMessage } from '@/lib/error-messages';
import { FormField, inputClassName } from '@/components/FormField';
import { LoadingState, ErrorState, EmptyState } from '@/components/PageStates';
import { getDictionary } from '@/i18n/get-dictionary';

const dictionary = getDictionary();
const t = dictionary.resident;

export default function MyVehiclesPage() {
  const [vehicles, setVehicles] = useState<MyVehicleDto[] | null>(null);
  const [units, setUnits] = useState<MyUnitDto[]>([]);
  const [error, setError] = useState(false);
  const [unitId, setUnitId] = useState('');
  const [plate, setPlate] = useState('');
  const [description, setDescription] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function load() {
    setError(false);
    Promise.all([getMyVehicles(), getMyUnits()])
      .then(([vehicleList, unitList]) => {
        setVehicles(vehicleList);
        setUnits(unitList);
        if (!unitId && unitList.length > 0) {
          setUnitId(unitList[0]!.unitId);
        }
      })
      .catch(() => setError(true));
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      await registerMyVehicle({ unitId, plate, description: description || undefined });
      setPlate('');
      setDescription('');
      load();
    } catch (err) {
      setFormError(getErrorMessage(err, dictionary));
    } finally {
      setSubmitting(false);
    }
  }

  if (error) {
    return (
      <ErrorState title={t.common.errorTitle} retryLabel={t.common.errorRetry} onRetry={load} />
    );
  }
  if (!vehicles) {
    return <LoadingState label={t.common.loading} />;
  }

  return (
    <div>
      <h1 className="text-2xl font-bold text-slate-900">{t.vehicles.title}</h1>
      <p className="mt-1 text-sm text-slate-500">{t.vehicles.subtitle}</p>

      {vehicles.length === 0 ? (
        <div className="mt-4">
          <EmptyState title={t.vehicles.emptyTitle} body={t.vehicles.emptyBody} />
        </div>
      ) : (
        <ul className="mt-4 divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
          {vehicles.map((vehicle) => (
            <li key={vehicle.id} className="flex items-center justify-between px-4 py-3">
              <div>
                <p className="text-sm font-medium text-slate-900">{vehicle.plate}</p>
                {vehicle.description && (
                  <p className="text-xs text-slate-500">{vehicle.description}</p>
                )}
              </div>
              <span className="text-xs text-slate-500">{vehicle.organizationName}</span>
            </li>
          ))}
        </ul>
      )}

      {units.length > 0 && (
        <form
          onSubmit={(event) => void handleSubmit(event)}
          className="mt-6 flex max-w-sm flex-col gap-4 rounded-lg border border-slate-200 bg-white p-4"
        >
          <h2 className="text-sm font-semibold text-slate-900">{t.vehicles.addTitle}</h2>
          {units.length > 1 && (
            <FormField label={t.vehicles.unitLabel} htmlFor="vehicle-unit">
              <select
                id="vehicle-unit"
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
          )}
          <FormField label={t.vehicles.plateLabel} htmlFor="vehicle-plate">
            <input
              id="vehicle-plate"
              required
              value={plate}
              onChange={(event) => setPlate(event.target.value)}
              className={inputClassName}
            />
          </FormField>
          <FormField label={t.vehicles.descriptionLabel} htmlFor="vehicle-description">
            <input
              id="vehicle-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              className={inputClassName}
            />
          </FormField>
          {formError && (
            <p role="alert" className="text-sm text-danger-600">
              {formError}
            </p>
          )}
          <Button type="submit" disabled={submitting}>
            {t.vehicles.submitButton}
          </Button>
        </form>
      )}
    </div>
  );
}
