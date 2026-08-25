'use client';

import { useEffect, useState } from 'react';
import type { NotificationDto, NotificationPreferencesDto } from '@acceso/types';
import { Button } from '@acceso/ui';
import { getDictionary } from '@/i18n/get-dictionary';
import {
  getNotificationPreferences,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  updateNotificationPreferences,
} from '@/lib/resources';
import { formatInTimeZone } from '@/lib/timezone';
import { LoadingState, ErrorState, EmptyState } from '@/components/PageStates';

const dictionary = getDictionary();
const t = dictionary.resident.notifications;
const tc = dictionary.resident.common;

function renderMessage(notification: NotificationDto): string {
  const payload = notification.payload as Record<string, string>;
  const time = payload.occurredAt
    ? formatInTimeZone(payload.occurredAt, notification.organizationTimezone)
    : '';

  switch (notification.type) {
    case 'VISITOR_REGISTERED':
      return t.messageVisitorRegistered
        .replace('{visitorName}', payload.visitorName ?? '')
        .replace('{unitLabel}', payload.unitLabel ?? '');
    case 'VISITOR_ENTERED':
      return t.messageVisitorEntered
        .replace('{visitorName}', payload.visitorName ?? '')
        .replace('{gateName}', payload.gateName ?? '')
        .replace('{time}', time);
    case 'VISITOR_EXITED':
      return t.messageVisitorExited
        .replace('{visitorName}', payload.visitorName ?? '')
        .replace('{gateName}', payload.gateName ?? '')
        .replace('{time}', time);
    case 'ACCESS_PASS_REVOKED':
      return t.messageAccessPassRevoked.replace('{visitorName}', payload.visitorName ?? '');
    default:
      return '';
  }
}

function PreferenceToggle({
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

export default function ResidentNotificationsPage() {
  const [notifications, setNotifications] = useState<NotificationDto[] | null>(null);
  const [error, setError] = useState(false);
  const [preferences, setPreferences] = useState<NotificationPreferencesDto | null>(null);
  const [prefMessage, setPrefMessage] = useState<string | null>(null);

  function load() {
    setError(false);
    setNotifications(null);
    listNotifications({ limit: 50 })
      .then((result) => setNotifications(result.data))
      .catch(() => setError(true));
    getNotificationPreferences().then(setPreferences);
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, []);

  async function handleMarkRead(id: string) {
    await markNotificationRead(id);
    setNotifications(
      (current) =>
        current?.map((n) => (n.id === id ? { ...n, readAt: new Date().toISOString() } : n)) ?? null,
    );
  }

  async function handleMarkAllRead() {
    await markAllNotificationsRead();
    setNotifications(
      (current) =>
        current?.map((n) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() })) ?? null,
    );
  }

  async function savePreference(patch: Partial<NotificationPreferencesDto>) {
    if (!preferences) return;
    const next = { ...preferences, ...patch };
    setPreferences(next);
    setPrefMessage(null);
    try {
      const updated = await updateNotificationPreferences(patch);
      setPreferences(updated);
      setPrefMessage(t.preferencesSaved);
    } catch {
      setPreferences(preferences);
    }
  }

  const hasUnread = notifications?.some((n) => !n.readAt) ?? false;

  return (
    <div>
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-slate-900">{t.title}</h1>
        {hasUnread && (
          <Button type="button" variant="secondary" onClick={() => void handleMarkAllRead()}>
            {t.markAllRead}
          </Button>
        )}
      </div>

      {error && <ErrorState title={tc.errorTitle} retryLabel={tc.errorRetry} onRetry={load} />}
      {!error && !notifications && <LoadingState label={tc.loading} />}
      {!error && notifications && notifications.length === 0 && (
        <EmptyState title={t.empty} body="" />
      )}

      {!error && notifications && notifications.length > 0 && (
        <ul className="mt-4 flex flex-col gap-2">
          {notifications.map((notification) => (
            <li
              key={notification.id}
              className={`rounded-lg border p-4 text-sm ${
                notification.readAt
                  ? 'border-slate-200 bg-white'
                  : 'border-slate-300 bg-slate-50 font-medium'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <p className="text-slate-800">{renderMessage(notification)}</p>
                {!notification.readAt && (
                  <button
                    type="button"
                    onClick={() => void handleMarkRead(notification.id)}
                    className="whitespace-nowrap text-xs font-medium text-slate-500 hover:text-slate-900"
                  >
                    {tc.close}
                  </button>
                )}
              </div>
              <p className="mt-1 text-xs font-normal text-slate-400">
                {formatInTimeZone(notification.createdAt, notification.organizationTimezone)}
              </p>
            </li>
          ))}
        </ul>
      )}

      {preferences && (
        <section className="mt-8 max-w-md rounded-lg border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-semibold text-slate-700">{t.preferencesTitle}</h2>
          {prefMessage && <p className="mt-2 text-xs text-success-700">{prefMessage}</p>}
          <div className="mt-3 flex flex-col gap-3">
            <PreferenceToggle
              id="pref-in-app"
              label={t.inAppEnabledLabel}
              checked={preferences.inAppEnabled}
              onChange={(value) => void savePreference({ inAppEnabled: value })}
            />
            <PreferenceToggle
              id="pref-email"
              label={t.emailEnabledLabel}
              checked={preferences.emailEnabled}
              onChange={(value) => void savePreference({ emailEnabled: value })}
            />
            <hr className="border-slate-100" />
            <PreferenceToggle
              id="pref-registered"
              label={t.visitorRegisteredLabel}
              checked={preferences.visitorRegistered}
              onChange={(value) => void savePreference({ visitorRegistered: value })}
            />
            <PreferenceToggle
              id="pref-entered"
              label={t.visitorEnteredLabel}
              checked={preferences.visitorEntered}
              onChange={(value) => void savePreference({ visitorEntered: value })}
            />
            <PreferenceToggle
              id="pref-exited"
              label={t.visitorExitedLabel}
              checked={preferences.visitorExited}
              onChange={(value) => void savePreference({ visitorExited: value })}
            />
          </div>
        </section>
      )}
    </div>
  );
}
