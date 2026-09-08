import { describe, expect, it } from 'vitest';
import { computeTodaysRecurringWindowUtc, startOfTodayUtc } from './timezone.util.js';

describe('startOfTodayUtc', () => {
  it('returns local midnight translated to the correct UTC instant', () => {
    // 2026-01-15T12:00:00Z is 06:00 local in America/Managua (UTC-6, no DST).
    const now = new Date('2026-01-15T12:00:00.000Z');
    const midnight = startOfTodayUtc('America/Managua', now);
    expect(midnight.toISOString()).toBe('2026-01-15T06:00:00.000Z');
  });
});

describe('computeTodaysRecurringWindowUtc', () => {
  // 2026-01-15 is a Thursday (dayOfWeek 4). 12:00Z is 06:00 local in
  // America/Managua (UTC-6, no DST — avoids any DST-transition ambiguity).
  const THURSDAY_NOON_UTC = new Date('2026-01-15T12:00:00.000Z');

  it('returns null when today is not a scheduled day', () => {
    const window = computeTodaysRecurringWindowUtc(
      { daysOfWeek: [1], startTime: '00:00', endTime: '23:00' }, // Monday only
      'America/Managua',
      THURSDAY_NOON_UTC,
    );
    expect(window).toBeNull();
  });

  it('resolves the local start/end time-of-day to the correct UTC instants', () => {
    const window = computeTodaysRecurringWindowUtc(
      { daysOfWeek: [4], startTime: '05:00', endTime: '08:00' },
      'America/Managua',
      THURSDAY_NOON_UTC,
    );
    expect(window).not.toBeNull();
    expect(window!.windowStart.toISOString()).toBe('2026-01-15T11:00:00.000Z');
    expect(window!.windowEnd.toISOString()).toBe('2026-01-15T14:00:00.000Z');
  });

  it('is timezone-agnostic in UTC itself (no offset to correct for)', () => {
    const window = computeTodaysRecurringWindowUtc(
      { daysOfWeek: [4], startTime: '10:00', endTime: '14:00' },
      'UTC',
      THURSDAY_NOON_UTC,
    );
    expect(window!.windowStart.toISOString()).toBe('2026-01-15T10:00:00.000Z');
    expect(window!.windowEnd.toISOString()).toBe('2026-01-15T14:00:00.000Z');
  });

  it("day-of-week is derived from the local calendar date, not now's UTC date", () => {
    // 2026-01-15T02:00Z is still 2026-01-14 (Wednesday, dayOfWeek 3) at 20:00 local in Managua.
    const lateUtcButEarlierLocal = new Date('2026-01-15T02:00:00.000Z');
    const wednesdayWindow = computeTodaysRecurringWindowUtc(
      { daysOfWeek: [3], startTime: '00:00', endTime: '23:59' },
      'America/Managua',
      lateUtcButEarlierLocal,
    );
    expect(wednesdayWindow).not.toBeNull();

    const thursdayWindow = computeTodaysRecurringWindowUtc(
      { daysOfWeek: [4], startTime: '00:00', endTime: '23:59' },
      'America/Managua',
      lateUtcButEarlierLocal,
    );
    expect(thursdayWindow).toBeNull();
  });
});
