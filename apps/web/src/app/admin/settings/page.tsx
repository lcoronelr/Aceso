'use client';

import { useCallback, useEffect, useState } from 'react';
import type { OrganizationPolicyDto, OrganizationSettingsDto } from '@acceso/types';
import { Button } from '@acceso/ui';
import { useAdminOrganizationId } from '@/lib/admin-org-context';
import { getDictionary } from '@/i18n/get-dictionary';
import {
  getOrganizationPolicy,
  getOrganizationSettings,
  updateOrganizationPolicy,
  updateOrganizationSettings,
} from '@/lib/resources';
import { FormField, inputClassName } from '@/components/FormField';
import { LoadingState, ErrorState } from '@/components/PageStates';

const dictionary = getDictionary();
const t = dictionary.admin.settings;
const tc = dictionary.admin.common;

type Tab = 'general' | 'invitations' | 'visitors' | 'security' | 'notifications';

function PolicyCheckbox({
  id,
  label,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label htmlFor={id} className="flex items-center gap-2 text-sm text-slate-700">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="h-4 w-4 rounded border-slate-300"
      />
      {label}
    </label>
  );
}

export default function AdminSettingsPage() {
  const organizationId = useAdminOrganizationId();
  const [tab, setTab] = useState<Tab>('general');

  const [settings, setSettings] = useState<OrganizationSettingsDto | null>(null);
  const [policy, setPolicy] = useState<OrganizationPolicyDto | null>(null);
  const [error, setError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(false);
    setSettings(null);
    setPolicy(null);
    Promise.all([getOrganizationSettings(organizationId), getOrganizationPolicy(organizationId)])
      .then(([s, p]) => {
        setSettings(s);
        setPolicy(p);
      })
      .catch(() => setError(true));
  }, [organizationId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  async function saveSettings() {
    if (!settings) return;
    setSaving(true);
    setMessage(null);
    setFieldError(null);
    try {
      const updated = await updateOrganizationSettings(organizationId, {
        name: settings.name,
        timezone: settings.timezone,
        contactEmail: settings.contactEmail,
        contactPhone: settings.contactPhone,
        logoUrl: settings.logoUrl,
      });
      setSettings(updated);
      setMessage(t.saved);
    } catch {
      setFieldError(t.saveError);
    } finally {
      setSaving(false);
    }
  }

  async function savePolicy(patch: Partial<OrganizationPolicyDto>) {
    if (!policy) return;
    const next = { ...policy, ...patch };
    setPolicy(next);
    setSaving(true);
    setMessage(null);
    setFieldError(null);
    try {
      const updated = await updateOrganizationPolicy(organizationId, patch);
      setPolicy(updated);
      setMessage(t.saved);
    } catch {
      setFieldError(t.saveError);
      setPolicy(policy);
    } finally {
      setSaving(false);
    }
  }

  const tabs: { id: Tab; label: string }[] = [
    { id: 'general', label: t.tabGeneral },
    { id: 'invitations', label: t.tabInvitations },
    { id: 'visitors', label: t.tabVisitors },
    { id: 'security', label: t.tabSecurity },
    { id: 'notifications', label: t.tabNotifications },
  ];

  return (
    <div>
      <h1 className="text-2xl font-bold text-slate-900">{t.title}</h1>

      {error && <ErrorState title={tc.errorTitle} retryLabel={tc.errorRetry} onRetry={load} />}

      {!error && (!settings || !policy) && <LoadingState label={tc.loading} />}

      {!error && settings && policy && (
        <div className="mt-4">
          <div className="flex gap-1 overflow-x-auto border-b border-slate-200">
            {tabs.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium ${
                  tab === item.id
                    ? 'border-slate-900 text-slate-900'
                    : 'border-transparent text-slate-500 hover:text-slate-700'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {message && <p className="mt-3 text-sm text-success-700">{message}</p>}
          {fieldError && (
            <p role="alert" className="mt-3 text-sm text-danger-600">
              {fieldError}
            </p>
          )}

          {tab === 'general' && (
            <div className="mt-4 flex max-w-md flex-col gap-4">
              <FormField label={t.nameLabel} htmlFor="org-name">
                <input
                  id="org-name"
                  className={inputClassName}
                  value={settings.name}
                  onChange={(event) => setSettings({ ...settings, name: event.target.value })}
                />
              </FormField>
              <FormField label={t.timezoneLabel} htmlFor="org-timezone" help={t.timezoneHelp}>
                <input
                  id="org-timezone"
                  className={inputClassName}
                  value={settings.timezone}
                  onChange={(event) => setSettings({ ...settings, timezone: event.target.value })}
                  placeholder="America/Managua"
                />
              </FormField>
              <FormField label={t.contactEmailLabel} htmlFor="org-contact-email">
                <input
                  id="org-contact-email"
                  type="email"
                  className={inputClassName}
                  value={settings.contactEmail ?? ''}
                  onChange={(event) =>
                    setSettings({ ...settings, contactEmail: event.target.value || null })
                  }
                />
              </FormField>
              <FormField label={t.contactPhoneLabel} htmlFor="org-contact-phone">
                <input
                  id="org-contact-phone"
                  className={inputClassName}
                  value={settings.contactPhone ?? ''}
                  onChange={(event) =>
                    setSettings({ ...settings, contactPhone: event.target.value || null })
                  }
                />
              </FormField>
              <FormField label={t.logoUrlLabel} htmlFor="org-logo-url">
                <input
                  id="org-logo-url"
                  className={inputClassName}
                  value={settings.logoUrl ?? ''}
                  onChange={(event) =>
                    setSettings({ ...settings, logoUrl: event.target.value || null })
                  }
                />
              </FormField>
              <div>
                <Button type="button" disabled={saving} onClick={() => void saveSettings()}>
                  {t.saveButton}
                </Button>
              </div>
            </div>
          )}

          {tab === 'invitations' && (
            <div className="mt-4 flex max-w-md flex-col gap-4">
              <p className="text-xs text-slate-500">{t.policyChangeSafetyNote}</p>
              <FormField
                label={t.maxInvitationDurationHoursLabel}
                htmlFor="max-invitation-duration"
              >
                <input
                  id="max-invitation-duration"
                  type="number"
                  min={1}
                  max={168}
                  className={inputClassName}
                  value={policy.maxInvitationDurationHours}
                  onChange={(event) =>
                    void savePolicy({ maxInvitationDurationHours: Number(event.target.value) })
                  }
                />
              </FormField>
              <FormField label={t.maxFutureInvitationDaysLabel} htmlFor="max-future-days">
                <input
                  id="max-future-days"
                  type="number"
                  min={1}
                  max={90}
                  className={inputClassName}
                  value={policy.maxFutureInvitationDays}
                  onChange={(event) =>
                    void savePolicy({ maxFutureInvitationDays: Number(event.target.value) })
                  }
                />
              </FormField>
              <FormField
                label={t.maxActiveInvitationsPerResidentLabel}
                htmlFor="max-active-invitations"
              >
                <input
                  id="max-active-invitations"
                  type="number"
                  min={1}
                  max={200}
                  className={inputClassName}
                  value={policy.maxActiveInvitationsPerResident}
                  onChange={(event) =>
                    void savePolicy({
                      maxActiveInvitationsPerResident: Number(event.target.value),
                    })
                  }
                />
              </FormField>
              <PolicyCheckbox
                id="allow-day-pass"
                label={t.allowDayPassLabel}
                checked={policy.allowDayPass}
                onChange={(value) => void savePolicy({ allowDayPass: value })}
              />
              <PolicyCheckbox
                id="allow-recurring-access"
                label={t.allowRecurringAccessLabel}
                checked={policy.allowRecurringAccess}
                onChange={(value) => void savePolicy({ allowRecurringAccess: value })}
              />
              <FormField
                label={t.maxRecurringDurationDaysLabel}
                htmlFor="max-recurring-duration-days"
              >
                <input
                  id="max-recurring-duration-days"
                  type="number"
                  min={1}
                  max={365}
                  className={inputClassName}
                  value={policy.maxRecurringDurationDays}
                  onChange={(event) =>
                    void savePolicy({ maxRecurringDurationDays: Number(event.target.value) })
                  }
                />
              </FormField>
              <FormField label={t.maxRecurringVisitsCapLabel} htmlFor="max-recurring-visits-cap">
                <input
                  id="max-recurring-visits-cap"
                  type="number"
                  min={1}
                  max={10_000}
                  className={inputClassName}
                  value={policy.maxRecurringVisitsCap}
                  onChange={(event) =>
                    void savePolicy({ maxRecurringVisitsCap: Number(event.target.value) })
                  }
                />
              </FormField>
            </div>
          )}

          {tab === 'visitors' && (
            <div className="mt-4 flex max-w-md flex-col gap-3">
              <p className="text-xs text-slate-500">{t.policyChangeSafetyNote}</p>
              <PolicyCheckbox
                id="require-document"
                label={t.requireVisitorDocumentLabel}
                checked={policy.requireVisitorDocument}
                onChange={(value) => void savePolicy({ requireVisitorDocument: value })}
              />
              <PolicyCheckbox
                id="require-dob"
                label={t.requireVisitorDateOfBirthLabel}
                checked={policy.requireVisitorDateOfBirth}
                onChange={(value) => void savePolicy({ requireVisitorDateOfBirth: value })}
              />
              <PolicyCheckbox
                id="require-phone"
                label={t.requireVisitorPhoneLabel}
                checked={policy.requireVisitorPhone}
                onChange={(value) => void savePolicy({ requireVisitorPhone: value })}
              />
              <PolicyCheckbox
                id="allow-vehicle-plate"
                label={t.allowResidentVehiclePlateLabel}
                checked={policy.allowResidentVehiclePlate}
                onChange={(value) => void savePolicy({ allowResidentVehiclePlate: value })}
              />
            </div>
          )}

          {tab === 'security' && (
            <div className="mt-4 flex max-w-md flex-col gap-3">
              <p className="text-xs text-slate-500">{t.policyChangeSafetyNote}</p>
              <PolicyCheckbox
                id="require-identity-check"
                label={t.requireGateIdentityCheckLabel}
                checked={policy.requireGateIdentityCheck}
                onChange={(value) => void savePolicy({ requireGateIdentityCheck: value })}
              />
            </div>
          )}

          {tab === 'notifications' && (
            <div className="mt-4 max-w-md rounded-lg border border-slate-200 bg-white p-4">
              <h2 className="text-sm font-semibold text-slate-700">{t.notificationsInfoTitle}</h2>
              <p className="mt-2 text-sm text-slate-600">{t.notificationsInfoBody}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
