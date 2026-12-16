import { describe, expect, it } from 'vitest';
import { fromSiteWallTime, siteDayDiff, siteDayKey, siteParts } from './siteTime';
import { fromDatetimeLocal, toDatetimeLocal } from './datetimeLocal';

describe('Tiraspol time', () => {
  it('reads an instant in Tiraspol time in winter (UTC+2) and summer (UTC+3)', () => {
    expect(siteParts('2026-12-15T22:30:00Z')).toEqual({ y: 2026, m: 12, d: 16, h: 0, min: 30 });
    expect(siteParts('2026-07-01T09:00:00Z')).toEqual({ y: 2026, m: 7, d: 1, h: 12, min: 0 });
  });

  it('puts a late-evening UTC event on the next Tiraspol day', () => {
    expect(siteDayKey('2026-12-15T22:30:00Z')).toBe('2026-12-16');
    expect(siteDayDiff('2026-12-15T22:30:00Z', '2026-12-15T10:00:00Z')).toBe(1);
  });

  it('turns Tiraspol wall time into the right instant', () => {
    expect(fromSiteWallTime(2026, 12, 16, 0, 30).toISOString()).toBe('2026-12-15T22:30:00.000Z');
    expect(fromSiteWallTime(2026, 7, 1, 12, 0).toISOString()).toBe('2026-07-01T09:00:00.000Z');
  });

  it('round-trips the datetime-local field in Tiraspol time', () => {
    expect(toDatetimeLocal('2026-07-01T09:00:00Z')).toBe('2026-07-01T12:00');
    expect(fromDatetimeLocal('2026-07-01T12:00')).toBe('2026-07-01T09:00:00.000Z');
  });
});
