'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button, Card } from '@acceso/ui';
import { Building2, Users, ArrowDownToLine, Plus } from 'lucide-react';
import { SearchInput } from '@/components/SearchInput';
import type { PlatformOrganizationSummaryDto, ActivationInfoDto } from '@acceso/types';
import { createPlatformOrganization, listPlatformOrganizations } from '@/lib/resources';
import { usePolling } from '@/lib/use-polling';
import { ApiError } from '@/lib/api';
import { ActivationDelivery } from '@/components/ActivationDelivery';
import { getEmailStatus } from '@/lib/resources';
import { DataTable } from '@/components/DataTable';
import { Modal } from '@/components/Modal';
import { FormField, inputClassName } from '@/components/FormField';
import { LoadingState, ErrorState, EmptyState } from '@/components/PageStates';
import { getDictionary } from '@/i18n/get-dictionary';

const dictionary = getDictionary();
const t = dictionary.platform;

export default function PlatformBoardPage() {
  const router = useRouter();
  const [organizations, setOrganizations] = useState<PlatformOrganizationSummaryDto[] | null>(null);
  const [search, setSearch] = useState('');
  const filteredOrganizations = organizations?.filter((organization) =>
    organization.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  );
  const [error, setError] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [emailStatus, setEmailStatus] = useState<Awaited<ReturnType<typeof getEmailStatus>> | null>(
    null,
  );
  useEffect(() => {
    void getEmailStatus()
      .then(setEmailStatus)
      .catch(() => setEmailStatus(null));
  }, []);

  function load() {
    listPlatformOrganizations()
      .then((result) => {
        setOrganizations(result);
        setError(false);
      })
      .catch(() => setError(true));
  }

  useEffect(load, []);
  usePolling(load);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-slate-900">{t.board.title}</h1>
          <p className="mt-2 max-w-xl text-sm leading-6 text-slate-500">
            {dictionary.experience.platformDescription}
          </p>
        </div>
        <Button type="button" onClick={() => setAddOpen(true)}>
          <Plus size={17} aria-hidden="true" />
          {t.board.addButton}
        </Button>
      </div>

      {organizations && !error && (
        <div className="mt-8 grid grid-cols-3 gap-2 sm:gap-4">
          {[
            { label: t.board.title, value: organizations.length, icon: Building2 },
            {
              label: t.board.residents,
              value: organizations.reduce((sum, org) => sum + org.residentsCount, 0),
              icon: Users,
            },
            {
              label: t.board.entriesToday,
              value: organizations.reduce((sum, org) => sum + org.entriesToday, 0),
              icon: ArrowDownToLine,
            },
          ].map(({ label, value, icon: Icon }) => (
            <Card key={label} className="min-w-0 max-sm:p-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs font-medium text-slate-500 sm:text-sm">{label}</p>
                <span className="hidden rounded-xl bg-blue-50 p-2.5 text-blue-600 sm:block">
                  <Icon size={19} aria-hidden="true" />
                </span>
              </div>
              <p className="mt-4 text-4xl font-semibold tabular-nums tracking-tight">{value}</p>
            </Card>
          ))}
        </div>
      )}

      <p
        className="mt-6 rounded-control border border-slate-200/70 bg-white/60 px-4 py-3 text-xs leading-5 text-slate-500"
        role="status"
      >
        {emailStatus?.mode === 'RESEND'
          ? `${dictionary.onboarding.emailReady}: ${emailStatus.sender}`
          : emailStatus
            ? dictionary.onboarding.emailSetup
            : dictionary.onboarding.emailUnknown}
      </p>
      <div className="mt-6">
        {organizations && organizations.length > 0 && (
          <div className="mb-4">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder={dictionary.experience.searchCommunities}
            />
          </div>
        )}
        {organizations && organizations.length > 0 && filteredOrganizations?.length === 0 && (
          <EmptyState title={dictionary.experience.noCommunitiesFound} body="" />
        )}

        {organizations === null && !error && <LoadingState label={t.common.loading} />}
        {error && (
          <ErrorState title={t.common.errorTitle} retryLabel={t.common.errorRetry} onRetry={load} />
        )}
        {organizations !== null && !error && organizations.length === 0 && (
          <EmptyState title={t.board.empty} body="" />
        )}
        {organizations !== null &&
          !error &&
          filteredOrganizations &&
          filteredOrganizations.length > 0 && (
            <DataTable
              rows={filteredOrganizations}
              rowKey={(row) => row.id}
              onRowClick={(row) => router.push(`/platform/${row.id}`)}
              columns={[
                { key: 'name', header: t.board.name, render: (row) => row.name },
                { key: 'units', header: t.board.units, render: (row) => row.unitsCount },
                {
                  key: 'residents',
                  header: t.board.residents,
                  render: (row) => row.residentsCount,
                },
                { key: 'guards', header: t.board.guards, render: (row) => row.guardsCount },
                {
                  key: 'entriesToday',
                  header: t.board.entriesToday,
                  render: (row) => row.entriesToday,
                },
              ]}
            />
          )}
      </div>

      <AddOrganizationModal open={addOpen} onClose={() => setAddOpen(false)} onCreated={load} />
    </div>
  );
}

function AddOrganizationModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [name, setName] = useState('');
  const [adminFullName, setAdminFullName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminAccountMode, setAdminAccountMode] = useState<'NEW' | 'EXISTING'>('NEW');
  const [timezone, setTimezone] = useState('America/Managua');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<{
    activation: ActivationInfoDto;
    organizationId: string;
    adminFullName: string;
    adminEmail: string;
  } | null>(null);

  function reset() {
    setName('');
    setAdminFullName('');
    setAdminEmail('');
    setAdminAccountMode('NEW');
    setTimezone('America/Managua');
    setResult(null);
    setError(null);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const response = await createPlatformOrganization({
        name,
        adminFullName,
        adminEmail,
        adminAccountMode,
        timezone,
      });
      setResult({
        activation: response.activation,
        organizationId: response.organization.id,
        adminFullName: response.admin.fullName,
        adminEmail: response.admin.email,
      });
      onCreated();
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 409
          ? dictionary.onboarding.conflict
          : dictionary.onboarding.createUncertain,
      );
      onCreated();
    } finally {
      setSubmitting(false);
    }
  }

  function handleClose() {
    reset();
    onClose();
  }

  return (
    <Modal open={open} onClose={handleClose} title={t.board.addTitle} dismissible={!submitting}>
      {result ? (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-slate-700">{t.board.activationCreated}</p>
          <p className="text-sm text-slate-700">
            {t.board.newAdminLabel} <strong>{result.adminFullName}</strong> ({result.adminEmail})
          </p>
          <ActivationDelivery activation={result.activation} />
          <Link className="text-sm underline" href={`/platform/${result.organizationId}`}>
            {dictionary.onboarding.manage}
          </Link>
          <div className="flex justify-end">
            <Button type="button" onClick={handleClose}>
              {t.common.close}
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-4">
          <FormField label={t.board.orgName} htmlFor="org-name">
            <input
              id="org-name"
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
              className={inputClassName}
            />
          </FormField>
          <FormField label={dictionary.onboarding.timezone} htmlFor="org-timezone">
            <select
              id="org-timezone"
              className={inputClassName}
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
            >
              {Intl.supportedValuesOf('timeZone').map((zone) => (
                <option key={zone} value={zone}>
                  {zone}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label={dictionary.onboarding.accountMode} htmlFor="org-account-mode">
            <select
              id="org-account-mode"
              className={inputClassName}
              value={adminAccountMode}
              onChange={(e) => setAdminAccountMode(e.target.value as 'NEW' | 'EXISTING')}
            >
              <option value="NEW">{dictionary.onboarding.newAccount}</option>
              <option value="EXISTING">{dictionary.onboarding.existingAccount}</option>
            </select>
          </FormField>
          <p className="text-sm text-slate-500">{dictionary.onboarding.accountHelp}</p>
          <FormField label={t.board.adminFullName} htmlFor="org-admin-name">
            <input
              id="org-admin-name"
              required
              value={adminFullName}
              onChange={(event) => setAdminFullName(event.target.value)}
              className={inputClassName}
            />
          </FormField>
          <FormField label={t.board.adminEmail} htmlFor="org-admin-email">
            <input
              id="org-admin-email"
              type="email"
              required
              value={adminEmail}
              onChange={(event) => setAdminEmail(event.target.value)}
              className={inputClassName}
            />
          </FormField>
          {error && (
            <p role="alert" className="text-sm text-danger-600">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-3">
            <Button type="button" variant="secondary" onClick={handleClose} disabled={submitting}>
              {t.common.cancel}
            </Button>
            <Button type="submit" disabled={submitting}>
              {t.common.add}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
