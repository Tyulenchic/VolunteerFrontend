import { describe, expect, it } from 'vitest';
import { taskDatesError } from './coordination';

const event = { startsAt: '2026-06-02T10:00:00Z', endsAt: '2026-06-02T14:00:00Z' };

describe('taskDatesError', () => {
  it('lets dates be empty or anywhere within the event, its edges included', () => {
    expect(taskDatesError(event, null, null)).toBeNull();
    expect(taskDatesError(event, '2026-06-02T10:00:00Z', '2026-06-02T14:00:00Z')).toBeNull();
    expect(taskDatesError(event, null, '2026-06-02T12:00:00Z')).toBeNull();
  });

  it('refuses a start after the end and dates outside the event, in Tiraspol time', () => {
    expect(taskDatesError(event, '2026-06-02T13:00:00Z', '2026-06-02T11:00:00Z')).toBe('Начало задачи не может быть позже её окончания.');
    expect(taskDatesError(event, '2026-06-02T09:00:00Z', null)).toBe('Начало задачи должно быть в пределах мероприятия: с 2 июня в 13:00 до 2 июня в 17:00.');
    expect(taskDatesError(event, null, '2026-06-03T09:00:00Z')).toMatch(/^Окончание задачи должно быть/);
  });
});
