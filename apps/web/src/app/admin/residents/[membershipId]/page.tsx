'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { Button, StatusBadge } from '@acceso/ui';
import type { ActivationInfoDto, ResidentMembershipDto } from '@acceso/types';
import { useAdminOrganizationId } from '@/lib/admin-org-context';
import {
  getResident,
  removeResidentFromUnit,
  resendResidentActivation,
  updateResidentStatus,
} from '@/lib/resources';
import { ActivationDelivery } from '@/components/ActivationDelivery';
import { getErrorMessage } from '@/lib/error-messages';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { LoadingState, ErrorState } from '@/components/PageStates';
import { getDictionary } from '@/i18n/get-dictionary';

const dictionary = getDictionary();
const t = dictionary.admin;

export default function ResidentDetailPage() {
  const organizationId = useAdminOrganizationId();
  const params = useParams<{ membershipId: string }>();
  const [resident, setResident] = useState<ResidentMembershipDto | null>(null);
  const [error, setError] = useState(false);
  const [removeUnitId, setRemoveUnitId] = useState<string | null>(null);
  const [statusConfirmOpen, setStatusConfirmOpen] = useState(false);
  const [activation, setActivation] = useState<ActivationInfoDto | null>(null);
  const [resendError, setResendError] = useState<string | null>(null);
  const [resending, setResending] = useState(false);

  async function load() {
    setError(false);
    try {
      setResident(await getResident(organizationId, params.membershipId));
    } catch {
      setError(true);
    }
  }

  useEffect(() => {
    // load() sets state asynchronously (after an await, inside its own try/
    // catch), not synchronously in this effect body — this is the standard
    // fetch-on-mount/param-change pattern, not a derived-state sync.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.membershipId]);

  if (error) {
    return (
      <ErrorState
        title={t.common.errorTitle}
        retryLabel={t.common.errorRetry}
        onRetry={() => void load()}
      />
    );
  }
  if (!resident) {
    return <LoadingState label={t.common.loading} />;
  }

  const isActive = resident.status === 'ACTIVE';

  return (
    <div>
      <Link
        href="/admin/residents"
        className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700 hover:underline"
      >
        <ArrowLeft size={16} /> {t.residents.backToList}
      </Link>

      <div className="mt-2 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{resident.fullName}</h1>
          <p className="text-sm text-slate-500">{resident.email}</p>
        </div>
        <div className="flex items-center gap-3">
          <StatusBadge
            tone={isActive ? 'authorized' : 'denied'}
            label={isActive ? t.common.statusActive : t.common.statusDisabled}
          />
          <Button type="button" variant="secondary" onClick={() => setStatusConfirmOpen(true)}>
            {isActive ? t.residents.disableButton : t.residents.enableButton}
          </Button>
        </div>
      </div>

      {!resident.accountActivated && (
        <div className="mt-4 rounded-card border border-warning-200 bg-warning-50 p-4">
          <p className="text-sm text-warning-900">{t.residents.notActivatedYet}</p>
          <Button
            type="button"
            variant="secondary"
            className="mt-2"
            disabled={resending}
            onClick={async () => {
              setResending(true);
              setResendError(null);
              try {
                const response = await resendResidentActivation(
                  organizationId,
                  resident.membershipId,
                );
                setActivation(response);
              } catch (err) {
                setResendError(getErrorMessage(err, dictionary));
              } finally {
                setResending(false);
              }
            }}
          >
            {t.residents.resendActivationButton}
          </Button>
          {resendError && (
            <p role="alert" className="mt-3 text-sm text-danger-600">
              {resendError}
            </p>
          )}
          {activation && (
            <div className="mt-3">
              <ActivationDelivery activation={activation} />
            </div>
          )}
        </div>
      )}

      <h2 className="mt-6 text-lg font-semibold text-slate-900">{t.residents.detailUnitsTitle}</h2>
      {resident.units.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">{t.residents.detailEmptyUnits}</p>
      ) : (
        <ul className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
          {resident.units.map((unit) => (
            <li key={unit.unitId} className="flex items-center justify-between px-4 py-3">
              <div>
                <p className="text-sm font-medium text-slate-900">{unit.displayName}</p>
                <p className="text-xs text-slate-500">
                  {unit.relationshipType}
                  {unit.isPrimary ? ` · ${t.units.isPrimary}` : ''}
                </p>
              </div>
              <Button type="button" variant="danger" onClick={() => setRemoveUnitId(unit.unitId)}>
                {t.common.remove}
              </Button>
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={removeUnitId !== null}
        title={t.common.confirmRemoveTitle}
        body={t.common.confirmRemoveBody}
        confirmLabel={t.common.confirmButton}
        cancelLabel={t.common.cancel}
        onCancel={() => setRemoveUnitId(null)}
        onConfirm={async () => {
          if (!removeUnitId) return;
          await removeResidentFromUnit(organizationId, removeUnitId, resident.membershipId);
          setRemoveUnitId(null);
          await load();
        }}
      />

      <ConfirmDialog
        open={statusConfirmOpen}
        title={isActive ? t.residents.disableButton : t.residents.enableButton}
        body={t.common.confirmRemoveBody}
        confirmLabel={t.common.confirmButton}
        cancelLabel={t.common.cancel}
        onCancel={() => setStatusConfirmOpen(false)}
        onConfirm={async () => {
          await updateResidentStatus(
            organizationId,
            resident.membershipId,
            isActive ? 'DISABLED' : 'ACTIVE',
          );
          setStatusConfirmOpen(false);
          await load();
        }}
      />
    </div>
  );
}
