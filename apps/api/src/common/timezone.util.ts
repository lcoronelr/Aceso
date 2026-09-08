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

export interface RecurringSchedule {
  /** 0=Sunday..6=Saturday. */
  daysOfWeek: number[];
  /** Organization-local wall-clock "HH:mm". */
  startTime: string;
  endTime: string;
}

function parseHHmm(value: string): [hour: number, minute: number] {
  const [hour, minute] = value.split(':').map(Number);
  return [hour ?? 0, minute ?? 0];
}

/**
 * Whether "now" falls within today's occurrence of a RecurrenceRule, in
 * the organization's own timezone — returns the UTC instants bounding
 * that occurrence (for use as bind parameters in the same atomic
 * redemption UPDATE that already compares against validFrom/validUntil
 * — see SecurityService.confirmEntry), or `null` if today's local
 * day-of-week isn't in the schedule at all.
 *
 * Reuses startOfTodayUtc's exact offset-derivation technique above
 * (format `now` through the zone twice, measure the drift, apply it) —
 * extended to also resolve the local day-of-week and a specific
 * start/end time-of-day rather than just midnight. Day-of-week is
 * computed from the local (year, month, day) treated as a UTC calendar
 * date: day-of-week depends only on the calendar date, never on
 * timezone, so this is correct regardless of what zone "today" was
 * resolved in.
 *
 * Recomputed fresh on every call (including a retried redemption
 * attempt) from `now` — never cached/stored — so there is no staleness
 * window: this is a UX correctness property (a few seconds of drift at
 * a day/time *boundary* is inconsequential), not a security one, unlike
 * the double-redemption race the rest of that query protects against.
 */
export function computeTodaysRecurringWindowUtc(
  rule: RecurringSchedule,
  timeZone: string,
  now: Date = new Date(),
): { windowStart: Date; windowEnd: Date } | null {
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
  const hour = get('hour') % 24;
  const minute = get('minute');
  const second = get('second');

  const localNowAsUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  const offsetMs = localNowAsUtc - now.getTime();

  const dayOfWeek = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  if (!rule.daysOfWeek.includes(dayOfWeek)) {
    return null;
  }

  const [startHour, startMinute] = parseHHmm(rule.startTime);
  const [endHour, endMinute] = parseHHmm(rule.endTime);
  const localStartAsUtc = Date.UTC(year, month - 1, day, startHour, startMinute, 0);
  const localEndAsUtc = Date.UTC(year, month - 1, day, endHour, endMinute, 0);

  return {
    windowStart: new Date(localStartAsUtc - offsetMs),
    windowEnd: new Date(localEndAsUtc - offsetMs),
  };
}
