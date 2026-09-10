/**
 * Converts an <input type="datetime-local"> value (e.g. "2026-08-20T14:30",
 * always timezone-naive — it's whatever the browser's UI showed, with no
 * offset attached) into the UTC instant that wall-clock time represents
 * IN A GIVEN IANA TIMEZONE — the organization's, not necessarily the
 * browser's. A resident in Miami creating an invitation for a Managua
 * organization means "2pm Managua time," not "2pm wherever my laptop
 * thinks it is," so `new Date(value).toISOString()` (which assumes the
 * browser's own local zone) would be silently wrong whenever the two
 * differ. See docs/security.md "Time handling."
 *
 * Uses only the platform Intl API (no date library): probe how
 * `timeZone` displays a UTC guess, measure the drift from the intended
 * wall-clock values, and correct for it. This is the standard
 * library-free zoned-time conversion technique; it's exact for ordinary
 * instants and only ambiguous during the one repeated hour of a
 * fall-back DST transition, which does not apply to America/Managua (no
 * DST) and is an acceptable, documented edge case elsewhere.
 */
export function zonedTimeToUtcIso(dateTimeLocal: string, timeZone: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(dateTimeLocal);
  if (!match) {
    throw new Error(`Expected a "YYYY-MM-DDTHH:mm" value, got "${dateTimeLocal}".`);
  }
  const [year, month, day, hour, minute] = match.slice(1).map(Number) as [
    number,
    number,
    number,
    number,
    number,
  ];

  const guessUtcMs = Date.UTC(year, month - 1, day, hour, minute, 0);
  const driftMs = offsetDriftMs(guessUtcMs, timeZone, { year, month, day, hour, minute });

  return new Date(guessUtcMs - driftMs).toISOString();
}

/** Formats a stored UTC ISO instant back into a given IANA timezone for display. */
export function formatInTimeZone(isoString: string, timeZone: string, locale = 'es-NI'): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(isoString));
}

/** A datetime-local input value in the community's zone, independent of the device zone. */
export function toDateTimeInput(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((value) => value.type === type)?.value ?? '00';
  return `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}`;
}

function offsetDriftMs(
  guessUtcMs: number,
  timeZone: string,
  target: { year: number; month: number; day: number; hour: number; minute: number },
): number {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(new Date(guessUtcMs));
  const get = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((part) => part.type === type)?.value ?? '0');

  // What the guess instant actually reads as, in `timeZone`.
  const shownUtcMs = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour') % 24,
    get('minute'),
    get('second'),
  );
  const intendedUtcMs = Date.UTC(
    target.year,
    target.month - 1,
    target.day,
    target.hour,
    target.minute,
    0,
  );

  return shownUtcMs - intendedUtcMs;
}
