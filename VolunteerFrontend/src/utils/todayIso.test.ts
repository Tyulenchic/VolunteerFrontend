import { describe, expect, it } from 'vitest';
import { todayIso } from './todayIso';

describe('todayIso', () => {
  it('пишет локальную дату с нулями', () => {
    expect(todayIso(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(todayIso(new Date(2026, 10, 24, 0, 1))).toBe('2026-11-24');
  });
});
