import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AxiosError, type AxiosResponse } from 'axios';
import { adminApi } from '../../api/admin';
import { bookletAdminApi } from '../../api/booklet';
import { systemApi } from '../../api/system';
import { NotificationProvider } from '../../context/NotificationContext';
import { ConfirmProvider } from '../ui/ConfirmDialog';
import { AccountRecoveryPanel } from './AccountRecoveryPanel';
import { EmailSupportPanel } from './EmailSupportPanel';
import { BookletModal } from './booklets/BookletModal';

vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ isAdmin: true, isSystemAdmin: true, user: { id: 'a1' } }) }));

const REFUSAL = 'Сервер отказал.';
const refusal = () => new AxiosError('400', 'ERR_BAD_REQUEST', undefined, undefined, { status: 400, data: { error: REFUSAL } } as AxiosResponse);
const show = (node: ReactNode) => render(<NotificationProvider><ConfirmProvider>{node}</ConfirmProvider></NotificationProvider>);
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(systemApi, 'getUserEmails').mockResolvedValue([]);
});
afterEach(() => { vi.restoreAllMocks(); });

/** Причина одна и стоит сразу перед блоком с нажатой кнопкой (или самой кнопкой). */
const expectBefore = async (button: () => HTMLElement) => {
  const alert = await screen.findByText(REFUSAL);
  expect(screen.getAllByRole('alert')).toEqual([alert]);
  expect(alert.nextElementSibling?.contains(button())).toBe(true);
};

describe('Причина отказа рядом с нажатой кнопкой', () => {
  it('смена email пользователя', async () => {
    vi.spyOn(adminApi, 'changeUserEmail').mockRejectedValue(refusal());
    show(<AccountRecoveryPanel userId="u1" email="old@b.md" isActive onDone={() => {}} />);
    click('Сменить email');
    fireEvent.change(screen.getByLabelText(/Новый email/), { target: { value: 'new@b.md' } });
    fireEvent.change(screen.getByLabelText(/Основание/), { target: { value: 'звонок' } });
    const submit = () => document.querySelector('form button[type=submit]') as HTMLElement;
    fireEvent.click(submit());
    fireEvent.click(document.querySelector('[role=dialog] .btn-danger') as HTMLElement);
    await expectBefore(submit);
  });

  it('ручное подтверждение почты', async () => {
    vi.spyOn(systemApi, 'confirmUserEmail').mockRejectedValue(refusal());
    show(<EmailSupportPanel userId="u1" emailConfirmed={false} onDone={() => {}} />);
    click('Подтвердить email вручную');
    fireEvent.change(screen.getByLabelText(/Основание подтверждения/), { target: { value: 'звонок' } });
    click('Подтвердить');
    await expectBefore(() => screen.getByRole('button', { name: 'Подтвердить' }));
  });

  it('книжка: передача аккаунту и сохранение данных показывают причину каждая у себя', async () => {
    vi.spyOn(bookletAdminApi, 'get').mockResolvedValue({
      id: 'b1', number: 7, label: 'V-00007', lastName: 'Иванов', firstName: 'Иван', middleName: null, birthYear: 2000, issuedAt: '2026-01-01',
      userId: null, accountDeleted: false, issuedBy: null, scans: [], freeAccounts: [], sameBooklets: [], createdAt: '2026-01-01T00:00:00Z',
    } as never);
    const onClose = vi.fn();
    const reassign = vi.spyOn(bookletAdminApi, 'reassign').mockRejectedValue(refusal());
    vi.spyOn(bookletAdminApi, 'update').mockRejectedValue(refusal());
    show(<BookletModal bookletId="b1" onClose={onClose} onChanged={() => {}} />);
    fireEvent.change(await screen.findByLabelText(/Передать другому аккаунту/), { target: { value: 'u2' } });
    click('Передать');
    // Под строкой с полем и кнопкой: на телефоне кнопка переносится вниз, и над полем причина была бы далеко от неё.
    expect((await screen.findByText(REFUSAL)).previousElementSibling?.contains(screen.getByRole('button', { name: 'Передать' }))).toBe(true);
    // Вписанный аккаунт не пропадает по Esc без вопроса, а после удачной передачи несохранённым не считается.
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Закрыть без сохранения?' })).getByRole('button', { name: 'Отмена' }));
    await waitFor(() => expect(screen.getAllByRole('dialog')).toHaveLength(1));
    expect((screen.getByLabelText(/Передать другому аккаунту/) as HTMLInputElement).value).toBe('u2');
    reassign.mockResolvedValueOnce(undefined as never);
    click('Передать');
    await waitFor(() => expect((screen.getByLabelText(/Передать другому аккаунту/) as HTMLInputElement).value).toBe(''));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.change(screen.getByLabelText('Фамилия'), { target: { value: 'Петров' } });
    click('Сохранить данные');
    await expectBefore(() => screen.getByRole('button', { name: 'Сохранить данные' }));
  });
});
