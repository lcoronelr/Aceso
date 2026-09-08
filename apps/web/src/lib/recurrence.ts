import type { RecurrenceScheduleDto } from '@acceso/types';

/**
 * Renders a RecurrenceRule's schedule as a short human-readable string
 * (e.g. "Mon, Wed, Fri · 07:00-16:00") for the few places that display a
 * RECURRING invitation/pass: the resident's InvitationDetailCard, the
 * public token/pass pages, and the guard scan result. `daysOfWeekShort`
 * comes from the active dictionary (`shared.daysOfWeekShort`) so this
 * stays locale-correct without a date library.
 */
export function formatRecurrenceSchedule(
  schedule: RecurrenceScheduleDto,
  daysOfWeekShort: readonly string[],
): string {
  const days = [...schedule.daysOfWeek]
    .sort((a, b) => a - b)
    .map((day) => daysOfWeekShort[day])
    .join(', ');
  return `${days} · ${schedule.startTime}-${schedule.endTime}`;
}
