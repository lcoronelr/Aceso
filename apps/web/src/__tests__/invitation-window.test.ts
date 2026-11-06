import { describe, expect, it } from 'vitest';
import { formatWindow, presetWindow } from '@/lib/invitation-window';

const MANAGUA = 'America/Managua'; // UTC-6, no DST

describe('presetWindow', () => {
  // 2026-09-10 12:00 UTC is 06:00 in Managua.
  const now = new Date('2026-09-10T12:00:00Z');

  it('"today" runs from now until 23:59 in the community time zone', () => {
    expect(presetWindow('today', now, MANAGUA, 24)).toEqual({
      validFrom: '2026-09-10T06:00',
      validUntil: '2026-09-10T23:59',
    });
  });

  it('"tomorrow" covers the whole next community day', () => {
    expect(presetWindow('tomorrow', now, MANAGUA, 24)).toEqual({
      validFrom: '2026-09-11T00:00',
      validUntil: '2026-09-11T23:59',
    });
  });

  it('is cut short to the community maximum invitation length', () => {
    expect(presetWindow('today', now, MANAGUA, 8)).toEqual({
      validFrom: '2026-09-10T06:00',
      validUntil: '2026-09-10T14:00',
    });
  });

  it('uses the community day, not the device or UTC day', () => {
    // 03:30 UTC on the 11th is still 21:30 on the 10th in Managua.
    expect(presetWindow('today', new Date('2026-09-11T03:30:00Z'), MANAGUA, 24)).toEqual({
      validFrom: '2026-09-10T21:30',
      validUntil: '2026-09-10T23:59',
    });
  });

  it('never produces an empty window at the very end of the day', () => {
    const lastMinute = presetWindow('today', new Date('2026-09-11T05:59:00Z'), MANAGUA, 2);
    expect(lastMinute).toEqual({ validFrom: '2026-09-10T23:59', validUntil: '2026-09-11T01:59' });
  });
});

describe('formatWindow', () => {
  it('formats both ends in the community time zone', () => {
    const text = formatWindow('2026-09-10T12:00:00Z', '2026-09-11T05:59:00Z', MANAGUA, 'en-US');
    expect(text).toContain('6:00');
    expect(text).toContain('11:59');
  });
});
