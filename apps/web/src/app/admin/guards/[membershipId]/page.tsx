'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { Button, StatusBadge } from '@acceso/ui';
import type { ActivationInfoDto, GuardMembershipDto } from '@acceso/types';
import { useAdminOrganizationId } from '@/lib/admin-org-context';
import {
  getGuard,
  removeGuardFromGate,
  resendGuardActivation,
  updateGuardStatus,
} from '@/lib/resources';
import { ActivationDelivery } from '@/components/ActivationDelivery';
import { getErrorMessage } from '@/lib/error-messages';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { LoadingState, ErrorState } from '@/components/PageStates';
import { getDictionary } from '@/i18n/get-dictionary';

const dictionary = getDictionary();
const t = dictionary.admin;

export default function GuardDetailPage() {
  const organizationId = useAdminOrganizationId();
  const params = useParams<{ membershipId: string }>();
  const [guard, setGuard] = useState<GuardMembershipDto | null>(null);
  const [error, setError] = useState(false);
  const [removeGateId, setRemoveGateId] = useState<string | null>(null);
  const [statusConfirmOpen, setStatusConfirmOpen] = useState(false);
  const [activation, setActivation] = useState<ActivationInfoDto | null>(null);
  const [resendError, setResendError] = useState<string | null>(null);
  const [resending, setResending] = useState(false);

  async function load() {
    setError(false);
    try {
      setGuard(await getGuard(organizationId, params.membershipId));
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
  if (!guard) {
    return <LoadingState label={t.common.loading} />;
  }

  const isActive = guard.status === 'ACTIVE';

  return (
    <div>
      <Link
        href="/admin/guards"
        className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700 hover:underline"
      >
        <ArrowLeft size={16} /> {t.guards.backToList}
      </Link>

      <div className="mt-2 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{guard.fullName}</h1>
          <p className="text-sm text-slate-500">{guard.email}</p>
        </div>
        <div className="flex items-center gap-3">
          <StatusBadge
            tone={isActive ? 'authorized' : 'denied'}
            label={isActive ? t.common.statusActive : t.common.statusDisabled}
          />
          <Button type="button" variant="secondary" onClick={() => setStatusConfirmOpen(true)}>
            {isActive ? t.guards.disableButton : t.guards.enableButton}
          </Button>
        </div>
      </div>

      {!guard.accountActivated && (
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
                const response = await resendGuardActivation(organizationId, guard.membershipId);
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

      <h2 className="mt-6 text-lg font-semibold text-slate-900">{t.guards.detailGatesTitle}</h2>
      {guard.gates.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">{t.guards.detailEmptyGates}</p>
      ) : (
        <ul className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
          {guard.gates.map((gate) => (
            <li key={gate.gateId} className="flex items-center justify-between px-4 py-3">
              <p className="text-sm font-medium text-slate-900">{gate.name}</p>
              <Button type="button" variant="danger" onClick={() => setRemoveGateId(gate.gateId)}>
                {t.common.remove}
              </Button>
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={removeGateId !== null}
        title={t.common.confirmRemoveTitle}
        body={t.common.confirmRemoveBody}
        confirmLabel={t.common.confirmButton}
        cancelLabel={t.common.cancel}
        onCancel={() => setRemoveGateId(null)}
        onConfirm={async () => {
          if (!removeGateId) return;
          await removeGuardFromGate(organizationId, removeGateId, guard.membershipId);
          setRemoveGateId(null);
          await load();
        }}
      />

      <ConfirmDialog
        open={statusConfirmOpen}
        title={isActive ? t.guards.disableButton : t.guards.enableButton}
        body={t.common.confirmRemoveBody}
        confirmLabel={t.common.confirmButton}
        cancelLabel={t.common.cancel}
        onCancel={() => setStatusConfirmOpen(false)}
        onConfirm={async () => {
          await updateGuardStatus(
            organizationId,
            guard.membershipId,
            isActive ? 'DISABLED' : 'ACTIVE',
          );
          setStatusConfirmOpen(false);
          await load();
        }}
      />
    </div>
  );
}
