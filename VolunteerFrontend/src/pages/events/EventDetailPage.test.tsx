// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { EventDetailPage } from './EventDetailPage';

const getById = vi.hoisted(() => vi.fn());
const tasks = vi.hoisted(() => vi.fn());
vi.mock('../../api/publicEvents', () => ({ publicEventsApi: { getById, tasks } }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('../../context/NotificationContext', () => ({ useNotification: () => ({ notify: vi.fn() }) }));
vi.mock('../../utils/eventCategories', () => ({ useEventCategories: () => ({ labelOf: (c: string) => c }) }));

afterEach(cleanup);

const open = (patch: object, work: object = { tasks: [], bring: [] }) => {
  tasks.mockResolvedValue(work);
  getById.mockResolvedValue({
    id: 'e1', title: 'Субботник', description: 'Описание', location: 'Тирасполь', category: 'Ecological', status: 'Completed',
    startsAt: '2022-04-09T07:00:00Z', endsAt: '2022-04-09T09:00:00Z', maxParticipants: null, approvedCount: 80, ...patch,
  });
  render(
    <MemoryRouter initialEntries={['/events/e1']}>
      <Routes><Route path="/events/:id" element={<EventDetailPage />} /></Routes>
    </MemoryRouter>,
  );
  return screen.findByRole('heading', { level: 1 });
};

describe('EventDetailPage: number of participants', () => {
  it('shows it for a finished event without a seat limit', async () => {
    await open({});
    expect(screen.queryByText('Участников: 80')).toBeTruthy();
  });

  it('hides it when the number is unknown or the event is not finished', async () => {
    await open({ approvedCount: 0 });
    expect(screen.queryByText(/Участников:/)).toBeNull();
    cleanup();
    await open({ status: 'Published' });
    expect(screen.queryByText(/Участников:/)).toBeNull();
  });
});

describe('EventDetailPage: tasks and what to bring', () => {
  it('lists the published tasks with free places and the bring list', async () => {
    await open({ status: 'Published' }, {
      tasks: [{ id: 't1', title: 'Полить саженцы', description: null, direction: 'Экология', city: 'Тирасполь', district: null, dueAt: null,
        status: 'Published', teamName: null, volunteersNeeded: 5, assigned: 2, freeSeats: 3 }],
      bring: [{ id: 'b1', name: 'Лейка', quantity: '1 шт' }],
    });
    expect(await screen.findByRole('heading', { name: 'Задачи' })).toBeTruthy();
    expect(screen.getByText('Полить саженцы')).toBeTruthy();
    expect(screen.getByText('свободно мест: 3 из 5')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Что взять с собой' })).toBeTruthy();
    expect(screen.getByText('Лейка')).toBeTruthy();
  });

  it('shows nothing when there are no tasks and nothing to bring', async () => {
    await open({ status: 'Published' });
    expect(screen.queryByRole('heading', { name: 'Задачи' })).toBeNull();
  });
});
