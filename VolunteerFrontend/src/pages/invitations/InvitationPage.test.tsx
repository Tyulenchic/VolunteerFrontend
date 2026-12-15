// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { InvitationPage } from './InvitationPage';

const api = vi.hoisted(() => ({ get: vi.fn(), accept: vi.fn(), decline: vi.fn() }));
const events = vi.hoisted(() => ({ getById: vi.fn(), tasks: vi.fn() }));
const notify = vi.hoisted(() => vi.fn());
vi.mock('../../api/invitations', () => ({ invitationsApi: api }));
vi.mock('../../api/publicEvents', () => ({ publicEventsApi: events }));
vi.mock('../../context/NotificationContext', () => ({ useNotification: () => ({ notify }) }));

afterEach(() => { cleanup(); vi.clearAllMocks(); });

const open = (status = 'Pending') => {
  api.get.mockResolvedValue({ id: 'i1', status, eventId: 'e1', eventTitle: 'Субботник', invitedByName: 'Ольга', createdAt: '2026-12-01T10:00:00Z', wishedTaskIds: [] });
  events.getById.mockResolvedValue({ id: 'e1', title: 'Субботник', description: 'Описание', location: 'Парк', startsAt: '2099-01-01T08:00:00Z', endsAt: '2099-01-01T10:00:00Z', imageUrl: null });
  events.tasks.mockResolvedValue({ tasks: [
    { id: 't1', title: 'Полить саженцы', description: null, direction: null, city: null, district: null, dueAt: null, status: 'Published', teamName: null, volunteersNeeded: 2, assigned: 0, freeSeats: 2 },
    { id: 't2', title: 'Регистрация', description: null, direction: null, city: null, district: null, dueAt: null, status: 'Published', teamName: null, volunteersNeeded: 1, assigned: 1, freeSeats: 0 },
  ], bring: [] });
  render(
    <MemoryRouter initialEntries={['/invitations/i1']}>
      <Routes><Route path="/invitations/:id" element={<InvitationPage />} /><Route path="/events/:id" element={<p>страница мероприятия</p>} /></Routes>
    </MemoryRouter>,
  );
};

describe('InvitationPage', () => {
  it('accepts the invitation with the chosen tasks', async () => {
    api.accept.mockResolvedValue({ assignedTaskIds: ['t1'] });
    open();
    expect(await screen.findByRole('heading', { level: 1, name: 'Субботник' })).toBeTruthy();
    expect(screen.getByText(/Приглашение от Ольга/)).toBeTruthy();
    expect((screen.getByRole('checkbox', { name: /Регистрация/ }) as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: /Полить саженцы/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Принять приглашение' }));
    await waitFor(() => expect(api.accept).toHaveBeenCalledWith('i1', ['t1']));
    expect(await screen.findByText('страница мероприятия')).toBeTruthy();
  });

  it('declines the invitation', async () => {
    api.decline.mockResolvedValue(undefined);
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Отклонить' }));
    await waitFor(() => expect(api.decline).toHaveBeenCalledWith('i1'));
    expect(await screen.findByText(/Вы отклонили приглашение/)).toBeTruthy();
  });
});
