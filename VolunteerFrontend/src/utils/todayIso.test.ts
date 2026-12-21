import { describe, expect, it } from 'vitest';
import { fromSiteWallTime } from './siteTime';
import { todayIso } from './todayIso';

describe('todayIso', () => {
  // Моменты задаются по часам Тирасполя, а не по поясу машины: тест одинаков в UTC, Кишинёве и где угодно.
  it('пишет дату по Тирасполю с нулями', () => {
    expect(todayIso(fromSiteWallTime(2026, 1, 5, 23, 59))).toBe('2026-01-05');
    expect(todayIso(fromSiteWallTime(2026, 11, 24, 0, 1))).toBe('2026-11-24');
  });
});
