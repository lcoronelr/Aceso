import type { NotificationDto } from '@acceso/types';
import { getDictionary } from '@/i18n/get-dictionary';
import { formatInTimeZone } from './timezone';

export function renderNotificationMessage(notification: NotificationDto): string {
  const t = getDictionary().resident.notifications;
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
