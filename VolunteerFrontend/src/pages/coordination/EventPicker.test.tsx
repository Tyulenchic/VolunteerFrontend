import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { CoordinationEvent } from '../../types/coordination';
import { EventPicker, formatWhen, groupEvents } from './EventPicker';

const NOW = Date.parse('2026-12-12T12:00:00Z');
const DAY = 86_400_000;

const ev = (id: string, status: string, startsAt: number, extra: Partial<CoordinationEvent> = {}): CoordinationEvent => ({
  id, title: id, status, startsAt: new Date(startsAt).toISOString(), endsAt: new Date(startsAt + 4 * 3_600_000).toISOString(),
  organizationId: null, organizationName: null, participants: 0, teams: 0, tasks: 0, pendingReviews: 0, openNeeds: 0, ...extra,
});

const list = [
  ev('Мафия', 'Published', NOW - 3_600_000),
  ev('Набережная', 'Published', NOW + DAY),
  ev('Открытки', 'Published', NOW + 7 * DAY, { organizationName: 'Greenhouse' }),
  ev('Лекция', 'Draft', NOW + 30 * DAY),
  ev('Подарки', 'Completed', NOW - 6 * DAY, { pendingReviews: 3 }),
  ev('Квест', 'Completed', NOW - 7 * DAY),
  ev('Велопрогулка', 'Cancelled', NOW - 20 * DAY),
];

afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('EventPicker: группы', () => {
  it('делит по времени и статусу, сортирует внутри группы', () => {
    const groups = groupEvents(list, NOW);
    expect(groups.map(g => [g.key, g.events.map(e => e.id)])).toEqual([
      ['now', ['Мафия']],
      ['upcoming', ['Набережная', 'Открытки']],
      ['drafts', ['Лекция']],
      ['past', ['Подарки', 'Квест']],
      ['cancelled', ['Велопрогулка']],
    ]);
    expect(groups.filter(g => g.collapsible).map(g => g.key)).toEqual(['past', 'cancelled']);
  });

  it('опубликованное, но уже закончившееся — в прошедших', () => {
    expect(groupEvents([ev('x', 'Published', NOW - 2 * DAY)], NOW)[0].key).toBe('past');
  });

  it('пишет «сегодня» и «завтра», год — только для другого года', () => {
    expect(formatWhen(new Date(NOW + DAY).toISOString(), NOW)).toMatch(/^завтра, \d\d:\d\d$/);
    expect(formatWhen('2025-03-01T10:00:00Z', NOW)).toMatch(/2025/);
    expect(formatWhen(new Date(NOW + 10 * DAY).toISOString(), NOW)).not.toMatch(/202/);
  });
});

describe('EventPicker: список', () => {
  const open = (value: string | null = 'Набережная', onChange = vi.fn()) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    render(<EventPicker events={list} value={value} onChange={onChange} />);
    fireEvent.click(screen.getByRole('combobox', { name: 'Мероприятие' }));
    return { onChange, listbox: screen.getByRole('listbox', { name: 'Мероприятия' }) };
  };

  it('прошедшие и отменённые свёрнуты, раскрываются по клику', () => {
    const { listbox } = open();
    const names = () => within(listbox).queryAllByRole('option').map(o => o.textContent ?? '');
    expect(names().some(t => t.startsWith('Подарки'))).toBe(false);
    expect(names().some(t => t.startsWith('Набережная'))).toBe(true);
    fireEvent.click(within(listbox).getByRole('option', { name: /Прошедшие/ }));
    expect(names().some(t => t.startsWith('Подарки'))).toBe(true);
  });

  it('выбранное из свёрнутой группы видно сразу', () => {
    const { listbox } = open('Квест');
    expect(within(listbox).getByRole('option', { selected: true }).textContent).toMatch(/^Квест/);
  });

  it('поиск находит и в свёрнутых группах, по организации тоже', () => {
    const { listbox } = open();
    const search = screen.getByRole('textbox', { name: 'Поиск мероприятия' });
    fireEvent.change(search, { target: { value: 'квест' } });
    expect(within(listbox).getAllByRole('option').map(o => o.textContent)).toEqual([expect.stringMatching(/^Квест/)]);
    fireEvent.change(search, { target: { value: 'greenhouse' } });
    expect(within(listbox).getAllByRole('option').map(o => o.textContent)).toEqual([expect.stringMatching(/^Открытки/)]);
    fireEvent.change(search, { target: { value: 'нет такого' } });
    expect(screen.getByText('Ничего не найдено')).toBeTruthy();
  });

  it('выбор мышью и с клавиатуры', () => {
    const { onChange, listbox } = open();
    fireEvent.click(within(listbox).getByRole('option', { name: /^Лекция/ }));
    expect(onChange).toHaveBeenLastCalledWith('Лекция');
    expect(screen.queryByRole('listbox')).toBeNull();

    fireEvent.click(screen.getByRole('combobox', { name: 'Мероприятие' }));
    const search = screen.getByRole('textbox', { name: 'Поиск мероприятия' });
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(onChange).toHaveBeenLastCalledWith('Открытки');
  });

  it('статус — бейджем, отчёты на проверке — счётчиком', () => {
    const { listbox } = open();
    expect(within(listbox).getByRole('option', { name: /^Мафия/ }).textContent).toMatch(/Идёт/);
    expect(within(listbox).getByRole('option', { name: /^Лекция/ }).textContent).toMatch(/Черновик/);
    fireEvent.click(within(listbox).getByRole('option', { name: /Прошедшие/ }));
    expect(within(listbox).getByRole('option', { name: /^Подарки/ }).textContent).toMatch(/3 на проверке/);
  });
});
