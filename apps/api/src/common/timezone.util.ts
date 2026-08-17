/**
 * Computes the UTC instant corresponding to local midnight, "today," in
 * the given IANA timezone — used for "X today" dashboard counts (see
 * AccessService.dashboardSummary), where "today" must mean the
 * organization's own calendar day, not the server's or UTC's.
 *
 * Works by formatting `now` twice through the same timezone-aware
 * Intl.DateTimeFormat, once for the real wall-clock time and once for
 * midnight on that same calendar date, then measuring both "as if UTC"
 * to derive the zone's current offset (this naturally handles DST,
 * unlike a fixed offset table) and applying it to translate local
 * midnight back to a true UTC instant.
 */
export function startOfTodayUtc(timeZone: string, now: Date = new Date()): Date {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const get = (type: string): number => Number(parts.find((p) => p.type === type)?.value ?? '0');
  const year = get('year');
  const month = get('month');
  const day = get('day');
  // formatToParts reports hour '24' at local midnight under hour12:false
  // in some ICU implementations — normalize to 0.
  const hour = get('hour') % 24;
  const minute = get('minute');
  const second = get('second');

  const localNowAsUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  const localMidnightAsUtc = Date.UTC(year, month - 1, day, 0, 0, 0);
  const offsetMs = localNowAsUtc - now.getTime();

  return new Date(localMidnightAsUtc - offsetMs);
}
