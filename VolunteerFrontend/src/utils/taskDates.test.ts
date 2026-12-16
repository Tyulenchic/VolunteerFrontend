import { describe, expect, it } from 'vitest';
import { taskDatesError } from './coordination';

const event = { startsAt: '2026-06-02T10:00:00Z', endsAt: '2026-06-02T14:00:00Z' };

describe('taskDatesError', () => {
  it('lets dates be empty or from 30 days before the event to 7 days after it, edges included', () => {
    expect(taskDatesError(event, null, null)).toBeNull();
    expect(taskDatesError(event, '2026-06-02T10:00:00Z', '2026-06-02T14:00:00Z')).toBeNull();
    expect(taskDatesError(event, null, '2026-06-02T12:00:00Z')).toBeNull();
    expect(taskDatesError(event, '2026-05-03T10:00:00Z', '2026-06-09T14:00:00Z')).toBeNull();
  });

  it('refuses a start after the end and dates outside that window, in Tiraspol time', () => {
    expect(taskDatesError(event, '2026-06-02T13:00:00Z', '2026-06-02T11:00:00Z')).toBe('Начало задачи не может быть позже её окончания.');
    expect(taskDatesError(event, '2026-05-03T09:59:00Z', null)).toBe('Начало задачи должно быть не раньше чем за 30 дней до мероприятия и не позже чем через 7 дней после него: с 3 мая в 13:00 до 9 июня в 17:00.');
    expect(taskDatesError(event, null, '2026-06-09T14:01:00Z')).toMatch(/^Окончание задачи должно быть/);
  });
});
