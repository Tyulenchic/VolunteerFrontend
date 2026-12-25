import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { CoordinationEvent } from '../../types/coordination';
import { EventPicker, eventGroupOf, formatWhen } from './EventPicker';

const NOW = Date.parse('2026-12-12T12:00:00Z');
const DAY = 86_400_000;

const ev = (id: string, status: string, startsAt: number, extra: Partial<CoordinationEvent> = {}): CoordinationEvent => ({
  id, title: id, status, startsAt: new Date(startsAt).toISOString(), endsAt: new Date(startsAt + 4 * 3_600_000).toISOString(),
  organizationId: null, organizationName: null, participants: 0, teams: 0, tasks: 0, pendingReviews: 0, openNeeds: 0, ...extra,
});

// В том порядке, в каком их отдаёт сервер: идут и предстоящие, черновики, прошедшие, отменённые.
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

describe('EventPicker: группы и даты', () => {
  it('делит по времени и статусу', () => {
    expect(list.map(e => eventGroupOf(e, NOW))).toEqual(['now', 'upcoming', 'upcoming', 'drafts', 'past', 'past', 'cancelled']);
    expect(eventGroupOf(ev('x', 'Published', NOW - 2 * DAY), NOW)).toBe('past');
  });

  it('пишет «сегодня» и «завтра», год — только для другого года', () => {
    expect(formatWhen(new Date(NOW + DAY).toISOString(), NOW)).toMatch(/^завтра, \d\d:\d\d$/);
    expect(formatWhen('2025-03-01T10:00:00Z', NOW)).toMatch(/2025/);
    expect(formatWhen(new Date(NOW + 10 * DAY).toISOString(), NOW)).not.toMatch(/202/);
  });
});

/** Сервер в миниатюре: поиск по названию и организации, страницы по skip/take. */
const fakeLoad = (all: CoordinationEvent[]) => vi.fn(async ({ search, skip, take }: { search?: string; skip: number; take: number }) => {
  const q = (search ?? '').toLowerCase();
  const found = all.filter(e => `${e.title} ${e.organizationName ?? ''}`.toLowerCase().includes(q));
  return { items: found.slice(skip, skip + take), totalCount: found.length };
});

describe('EventPicker: список', () => {
  const open = async (selected: string | null = 'Набережная', events = list) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const onChange = vi.fn();
    const load = fakeLoad(events);
    const picked = events.find(e => e.id === selected) ?? null;
    render(<EventPicker selected={picked} onChange={onChange} load={load} />);
    fireEvent.click(screen.getByRole('combobox', { name: 'Мероприятие' }));
    const listbox = screen.getByRole('listbox', { name: 'Мероприятия' });
    await waitFor(() => expect(within(listbox).queryAllByRole('option').length).toBeGreaterThan(0));
    return { onChange, load, listbox };
  };
  const names = (listbox: HTMLElement) => within(listbox).queryAllByRole('option').map(o => o.textContent ?? '');

  it('показывает группы в порядке сервера, статус — бейджем', async () => {
    const { listbox } = await open();
    expect(screen.getByText('Идут сейчас')).toBeTruthy();
    expect(screen.getByText('Отменённые')).toBeTruthy();
    expect(within(listbox).getByRole('option', { name: /^Мафия/ }).textContent).toMatch(/Идёт/);
    expect(within(listbox).getByRole('option', { name: /^Лекция/ }).textContent).toMatch(/Черновик/);
    expect(within(listbox).getByRole('option', { selected: true }).textContent).toMatch(/^Набережная/);
  });

  it('ищет на сервере, по организации тоже', async () => {
    const { listbox, load } = await open();
    fireEvent.change(screen.getByRole('textbox', { name: 'Поиск мероприятия' }), { target: { value: 'greenhouse' } });
    await waitFor(() => expect(load).toHaveBeenLastCalledWith({ search: 'greenhouse', skip: 0, take: 30 }));
    await waitFor(() => expect(names(listbox)).toEqual([expect.stringMatching(/^Открытки/)]));
    fireEvent.change(screen.getByRole('textbox', { name: 'Поиск мероприятия' }), { target: { value: 'нет такого' } });
    await waitFor(() => expect(screen.getByText('Ничего не найдено')).toBeTruthy());
  });

  it('берёт по 30 и подгружает следующие при прокрутке', async () => {
    const many = Array.from({ length: 45 }, (_, i) => ev(`Событие ${i + 1}`, 'Published', NOW + (i + 1) * DAY));
    const { listbox, load } = await open(null, many);
    await waitFor(() => expect(load).toHaveBeenCalledWith({ search: undefined, skip: 0, take: 30 }));
    // В jsdom у списка нет размеров, поэтому вторая страница догружается сама, как при короткой первой странице.
    await waitFor(() => expect(names(listbox)).toHaveLength(45));
    expect(load).toHaveBeenCalledWith({ search: undefined, skip: 30, take: 30 });
    expect(screen.getByText(/Всего мероприятий: 45/)).toBeTruthy();
  });

  it('выбор мышью и с клавиатуры', async () => {
    const { onChange, listbox } = await open();
    fireEvent.click(within(listbox).getByRole('option', { name: /^Лекция/ }));
    expect(onChange).toHaveBeenLastCalledWith('Лекция');
    expect(screen.queryByRole('listbox')).toBeNull();

    fireEvent.click(screen.getByRole('combobox', { name: 'Мероприятие' }));
    await waitFor(() => expect(screen.getAllByRole('option').length).toBeGreaterThan(0));
    const search = screen.getByRole('textbox', { name: 'Поиск мероприятия' });
    await act(async () => { fireEvent.keyDown(search, { key: 'ArrowDown' }); });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(onChange).toHaveBeenLastCalledWith('Открытки');
  });

  it('Enter сразу после набора не открывает мероприятие из прежнего списка', async () => {
    const { onChange, listbox } = await open(null);
    const search = screen.getByRole('textbox', { name: 'Поиск мероприятия' });
    fireEvent.change(search, { target: { value: 'Открытки' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('listbox')).toBeTruthy();

    await waitFor(() => expect(names(listbox)).toEqual([expect.stringMatching(/^Открытки/)]));
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledExactlyOnceWith('Открытки');
  });

  it('Enter ничего не выбирает, пока сервер отвечает на новый поиск и если он не ответил', async () => {
    const { onChange, load } = await open(null);
    let fail = () => {};
    load.mockImplementationOnce(() => new Promise((_, reject) => { fail = () => reject(new Error('нет связи')); }));
    const search = screen.getByRole('textbox', { name: 'Поиск мероприятия' });
    fireEvent.change(search, { target: { value: 'Открытки' } });
    await waitFor(() => expect(load).toHaveBeenLastCalledWith({ search: 'Открытки', skip: 0, take: 30 }));
    fireEvent.keyDown(search, { key: 'Enter' });
    await act(async () => { fail(); });
    expect(screen.getByText(/Не удалось загрузить/)).toBeTruthy();
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(onChange).not.toHaveBeenCalled();
  });
});
