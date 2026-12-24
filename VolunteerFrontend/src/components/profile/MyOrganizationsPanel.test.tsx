import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AxiosError, type AxiosResponse } from 'axios';
import { organizationsApi } from '../../api/organizations';
import { NotificationProvider } from '../../context/NotificationContext';
import { MyOrganizationsPanel } from './MyOrganizationsPanel';

vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
afterEach(() => { vi.restoreAllMocks(); });

const withdrawFailing = async (status: number, data: object) => {
  vi.spyOn(organizationsApi, 'myMemberships').mockResolvedValue([]);
  vi.spyOn(organizationsApi, 'myApplications').mockResolvedValue([
    { id: 'a1', organizationId: 'o1', organizationName: 'Штаб', status: 'Pending', createdAt: '2026-12-01T10:00:00Z' },
  ] as never);
  vi.spyOn(organizationsApi, 'withdraw').mockRejectedValue(new AxiosError(String(status), 'ERR', undefined, undefined, { status, data } as AxiosResponse));
  render(<MemoryRouter><NotificationProvider><MyOrganizationsPanel /></NotificationProvider></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: /Отозвать/ }));
};

describe('MyOrganizationsPanel: отзыв заявки не удался', () => {
  it('сбой сервера: понятный текст и код ошибки вместо «Внутренняя ошибка сервера.»', async () => {
    await withdrawFailing(500, { error: 'Внутренняя ошибка сервера.', traceId: 'abcd1234' });
    expect(await screen.findByText(/Не удалось отозвать заявку\. На сервере сбой.*Код ошибки: abcd1234/)).toBeTruthy();
    expect(screen.queryByText(/Внутренняя ошибка сервера/)).toBeNull();
  });

  it('отказ по правилам: причина сервера остаётся', async () => {
    await withdrawFailing(409, { error: 'Заявку уже рассмотрели.' });
    expect(await screen.findByText('Не удалось отозвать заявку. Заявку уже рассмотрели.')).toBeTruthy();
  });
});
