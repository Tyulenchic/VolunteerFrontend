import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AxiosError, AxiosHeaders } from 'axios';

vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('../../context/NotificationContext', () => ({ useNotification: () => ({ notify: vi.fn() }) }));
vi.mock('../../api/publicUsers', () => ({ publicUsersApi: { getById: vi.fn() } }));
vi.mock('../../api/news', () => ({ newsApi: { getById: vi.fn() } }));
// Страницу показа (ProfileView) здесь не проверяем — достаточно имени.
vi.mock('../../components/profile/ProfileView', () => ({
  ProfileView: ({ user }: { user: { firstName: string } }) => <p>{user.firstName}</p>,
  publicName: (u: { firstName: string }) => u.firstName,
}));

import { publicUsersApi } from '../../api/publicUsers';
import { newsApi } from '../../api/news';
import { UserProfilePage } from './UserProfilePage';
import { NewsDetailPage } from '../news/NewsDetailPage';

const getUser = publicUsersApi.getById as unknown as ReturnType<typeof vi.fn>;
const getNews = newsApi.getById as unknown as ReturnType<typeof vi.fn>;

const httpError = (status: number) => {
  const config = { headers: new AxiosHeaders() };
  return new AxiosError('fail', String(status), config, null, { status, statusText: '', headers: {}, config, data: {} });
};

const openProfile = () => render(
  <MemoryRouter initialEntries={['/users/11111111-1111-1111-1111-111111111111']}>
    <Routes><Route path="/users/:id" element={<UserProfilePage />} /></Routes>
  </MemoryRouter>,
);
const openNews = () => render(
  <MemoryRouter initialEntries={['/news/22222222-2222-2222-2222-222222222222']}>
    <Routes><Route path="/news/:id" element={<NewsDetailPage />} /></Routes>
  </MemoryRouter>,
);

// «Не найдено» пишем только на ответ 404; сбой сервера или связи — ошибка с «Повторить».
describe('публичные страницы: «не найдено» против сбоя загрузки', () => {
  beforeEach(() => { getUser.mockReset(); getNews.mockReset(); vi.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it('профиль: 404 — «Пользователь не найден», без кнопки «Повторить»', async () => {
    getUser.mockRejectedValueOnce(httpError(404));
    openProfile();
    expect(await screen.findByText('Пользователь не найден')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Повторить/ })).toBeNull();
  });

  it('профиль: 500 — ошибка загрузки, «Повторить» открывает профиль', async () => {
    getUser.mockRejectedValueOnce(httpError(500)).mockResolvedValueOnce({ id: '1', firstName: 'Марина', isClosed: false });
    openProfile();
    expect(await screen.findByText(/Не удалось загрузить профиль/)).toBeTruthy();
    expect(screen.queryByText('Пользователь не найден')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Повторить/ }));
    expect((await screen.findAllByText('Марина')).length).toBeGreaterThan(0);
  });

  it('профиль: обрыв связи (без ответа сервера) — тоже ошибка, а не «не найден»', async () => {
    getUser.mockRejectedValueOnce(new AxiosError('Network Error', 'ERR_NETWORK'));
    openProfile();
    expect(await screen.findByText(/Не удалось загрузить профиль/)).toBeTruthy();
  });

  it('новость: 404 — «Новость не найдена», 500 — «Повторить»', async () => {
    getNews.mockRejectedValueOnce(httpError(404));
    const { unmount } = openNews();
    expect(await screen.findByText('Новость не найдена')).toBeTruthy();
    unmount();

    getNews.mockRejectedValueOnce(httpError(503));
    openNews();
    expect(await screen.findByText(/Не удалось загрузить новость/)).toBeTruthy();
    expect(screen.queryByText('Новость не найдена')).toBeNull();
  });
});
