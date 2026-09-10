import { describe, expect, it } from 'vitest';
import { formatInTimeZone, toDateTimeInput, zonedTimeToUtcIso } from '@/lib/timezone';

describe('zonedTimeToUtcIso', () => {
  it('converts America/Managua (fixed UTC-06:00, no DST) wall-clock time to UTC', () => {
    expect(zonedTimeToUtcIso('2026-08-20T14:30', 'America/Managua')).toBe(
      '2026-08-20T20:30:00.000Z',
    );
  });

  it('handles midnight correctly for America/Managua', () => {
    expect(zonedTimeToUtcIso('2026-08-20T00:00', 'America/Managua')).toBe(
      '2026-08-20T06:00:00.000Z',
    );
  });

  it('rolls over to the next UTC day near end-of-day Managua time', () => {
    expect(zonedTimeToUtcIso('2026-08-20T23:00', 'America/Managua')).toBe(
      '2026-08-21T05:00:00.000Z',
    );
  });

  it('accounts for DST when the organization timezone observes it (August, EDT = UTC-4)', () => {
    expect(zonedTimeToUtcIso('2026-08-20T14:30', 'America/New_York')).toBe(
      '2026-08-20T18:30:00.000Z',
    );
  });

  it('accounts for DST when the organization timezone observes it (January, EST = UTC-5)', () => {
    expect(zonedTimeToUtcIso('2026-01-20T14:30', 'America/New_York')).toBe(
      '2026-01-20T19:30:00.000Z',
    );
  });

  it('treats UTC itself as a no-op conversion', () => {
    expect(zonedTimeToUtcIso('2026-08-20T14:30', 'UTC')).toBe('2026-08-20T14:30:00.000Z');
  });

  it('rejects a value without minutes precision', () => {
    expect(() => zonedTimeToUtcIso('2026-08-20T14', 'America/Managua')).toThrow();
  });

  it('rejects a value with a stray offset already attached', () => {
    expect(() => zonedTimeToUtcIso('2026-08-20T14:30Z', 'America/Managua')).toThrow();
  });
});

describe('formatInTimeZone', () => {
  it('renders a UTC instant in America/Managua local time', () => {
    const formatted = formatInTimeZone('2026-08-20T20:30:00.000Z', 'America/Managua');
    // Exact locale punctuation varies by ICU data; assert on the digits
    // that must appear for 20:30 UTC to read as 2:30pm in UTC-06:00.
    expect(formatted).toContain('20');
    expect(formatted).toMatch(/2:30|14:30/);
  });
});

describe('invitation datetime input defaults', () => {
  it('uses the community day at a UTC date boundary', () => {
    expect(toDateTimeInput(new Date('2026-09-10T02:30:00Z'), 'America/Managua')).toBe(
      '2026-09-09T20:30',
    );
  });

  it('formats midnight as 00:00 and round-trips the intended instant', () => {
    const input = toDateTimeInput(new Date('2026-09-10T06:00:00Z'), 'America/Managua');
    expect(input).toBe('2026-09-10T00:00');
    expect(zonedTimeToUtcIso(input, 'America/Managua')).toBe('2026-09-10T06:00:00.000Z');
  });
});
