import { toDateTimeInput, zonedTimeToUtcIso } from './timezone';

/** Datetime-local values ("YYYY-MM-DDTHH:mm") in the community's time zone. */
export interface InvitationWindow {
  validFrom: string;
  validUntil: string;
}

export type WindowPreset = 'today' | 'tomorrow';

function addDays(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/**
 * "Today": from now until 23:59 community time. "Tomorrow": the whole of
 * tomorrow. Either is cut short to the community's maximum invitation
 * length, so a preset never produces a window the API will reject.
 */
export function presetWindow(
  preset: WindowPreset,
  now: Date,
  timeZone: string,
  maxDurationHours: number,
): InvitationWindow {
  const nowLocal = toDateTimeInput(now, timeZone);
  const validFrom = preset === 'today' ? nowLocal : `${addDays(nowLocal.slice(0, 10), 1)}T00:00`;
  const startMs = Date.parse(zonedTimeToUtcIso(validFrom, timeZone));
  const capMs = startMs + maxDurationHours * 60 * 60 * 1000;
  const endOfDay = `${validFrom.slice(0, 10)}T23:59`;
  const endOfDayMs = Date.parse(zonedTimeToUtcIso(endOfDay, timeZone));
  const validUntil =
    endOfDayMs > startMs && endOfDayMs <= capMs
      ? endOfDay
      : toDateTimeInput(new Date(capMs), timeZone);
  return { validFrom, validUntil };
}

/** e.g. "5 nov 2026, 3:15 p. m. – 11:59 p. m." in the community's time zone. */
export function formatWindow(
  validFromIso: string,
  validUntilIso: string,
  timeZone: string,
  locale = 'es-NI',
): string {
  const format = new Intl.DateTimeFormat(locale, {
    timeZone,
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const from = new Date(validFromIso);
  const until = new Date(validUntilIso);
  return typeof format.formatRange === 'function'
    ? format.formatRange(from, until)
    : `${format.format(from)} – ${format.format(until)}`;
}
