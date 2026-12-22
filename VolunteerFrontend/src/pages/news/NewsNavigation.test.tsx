import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useLayoutEffect } from 'react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate, type NavigateFunction } from 'react-router-dom';

vi.mock('../../api/news', () => ({ newsApi: { getActual: vi.fn(), getById: vi.fn() } }));

import { newsApi } from '../../api/news';
import { ScrollManager } from '../../components/ScrollManager';
import { NewsDetailPage } from './NewsDetailPage';
import { NewsPage } from './NewsPage';

const getActual = newsApi.getActual as unknown as ReturnType<typeof vi.fn>;
const getById = newsApi.getById as unknown as ReturnType<typeof vi.fn>;

// 25 новостей: по 9 на странице — три страницы. Чётные — «Экология», нечётные — «События».
const NEWS = Array.from({ length: 25 }, (_, i) => ({
  id: `n${i + 1}`, title: `Новость ${i + 1}`, summary: '', content: `Текст ${i + 1}`,
  category: i % 2 ? 'Экология' : 'События', createdAt: '2026-12-01T10:00:00Z', publishedAt: '2026-12-01T10:00:00Z',
}));

// Текущий адрес и навигация роутера — как у кнопок «Назад» / «Вперёд» браузера.
const probe: { nav: NavigateFunction | null; where: string } = { nav: null, where: '' };
function Probe() {
  const navigate = useNavigate();
  const loc = useLocation();
  useLayoutEffect(() => { probe.nav = navigate; probe.where = loc.pathname + loc.search; });
  return null;
}

const renderAt = (url: string) => render(
  <MemoryRouter initialEntries={[url]}>
    <ScrollManager />
    <Probe />
    <Routes>
      <Route path="/news" element={<NewsPage />} />
      <Route path="/news/:id" element={<NewsDetailPage />} />
    </Routes>
  </MemoryRouter>,
);
const pages = () => screen.getByRole('button', { name: 'Страница 1' }).parentElement!;
const open = (title: string) => fireEvent.click(screen.getByRole('heading', { name: title }));
const back = () => act(() => { void probe.nav!(-1); });
const forward = () => act(() => { void probe.nav!(1); });

let scrollTo: ReturnType<typeof vi.fn>;
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  getActual.mockResolvedValue({ items: NEWS, totalCount: NEWS.length });
  getById.mockImplementation(async (id: string) => NEWS.find(n => n.id === id));
  scrollTo = vi.fn();
  window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
  Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: 5000 });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('Новости: возврат к списку', () => {
  it('с первой страницы: «Назад» возвращает на первую', async () => {
    renderAt('/news');
    await screen.findByText('Новость 1');
    open('Новость 3');
    expect(await screen.findByRole('heading', { level: 1, name: 'Новость 3' })).toBeTruthy();
    back();
    expect(await screen.findByText('Новость 1')).toBeTruthy();
    expect(probe.where).toBe('/news');
  });

  it('со второй страницы: номер страницы в адресе и после «Назад» та же страница', async () => {
    renderAt('/news');
    await screen.findByText('Новость 1');
    fireEvent.click(within(pages()).getByRole('button', { name: 'Страница 2' }));
    expect(probe.where).toBe('/news?page=2');
    expect(await screen.findByText('Новость 10')).toBeTruthy();
    open('Новость 12');
    await screen.findByRole('heading', { level: 1, name: 'Новость 12' });
    back();
    expect(await screen.findByText('Новость 10')).toBeTruthy();
    expect(screen.queryByText('Новость 1')).toBeNull();
    expect(within(pages()).getByRole('button', { name: 'Страница 2' }).getAttribute('aria-current')).toBe('page');
  });

  it('с последней страницы', async () => {
    renderAt('/news?page=3');
    expect(await screen.findByText('Новость 25')).toBeTruthy();
    open('Новость 25');
    await screen.findByRole('heading', { level: 1, name: 'Новость 25' });
    back();
    expect(await screen.findByText('Новость 19')).toBeTruthy();
    expect(probe.where).toBe('/news?page=3');
  });

  it('смена страницы не добавляет записей в историю: «Назад» из новости — сразу к списку', async () => {
    renderAt('/news');
    await screen.findByText('Новость 1');
    fireEvent.click(within(pages()).getByRole('button', { name: 'Страница 2' }));
    fireEvent.click(within(pages()).getByRole('button', { name: 'Страница 3' }));
    open('Новость 20');
    await screen.findByRole('heading', { level: 1, name: 'Новость 20' });
    back();
    await screen.findByText('Новость 19');
    expect(probe.where).toBe('/news?page=3');
    back(); // дальше истории нет: адрес не меняется
    expect(probe.where).toBe('/news?page=3');
  });

  it('поиск и категория сохраняются', async () => {
    renderAt('/news');
    await screen.findByText('Новость 1');
    fireEvent.click(screen.getByRole('button', { name: /Экология/ }));
    fireEvent.change(screen.getByPlaceholderText('Поиск новостей...'), { target: { value: 'Новость 1' } });
    await vi.waitFor(() => expect(probe.where).toContain('q='), { timeout: 2000 });
    expect(probe.where).toContain('cat=');
    open('Новость 14');
    await screen.findByRole('heading', { level: 1, name: 'Новость 14' });
    back();
    expect(await screen.findByText('Новость 12')).toBeTruthy();
    expect(screen.queryByText('Новость 13')).toBeNull(); // «События» скрыты
    expect((screen.getByPlaceholderText('Поиск новостей...') as HTMLInputElement).value).toBe('Новость 1');
    expect(screen.getByRole('button', { name: /Экология/ }).getAttribute('aria-pressed')).toBe('true');
  });

  it('позиция прокрутки списка восстанавливается при «Назад»', async () => {
    renderAt('/news?page=2');
    await screen.findByText('Новость 10');
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 1240 });
    fireEvent.scroll(window);
    await new Promise(r => requestAnimationFrame(() => r(null)));
    open('Новость 11');
    await screen.findByRole('heading', { level: 1, name: 'Новость 11' });
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 0, behavior: 'instant' }); // новость — сверху
    back();
    await screen.findByText('Новость 10');
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 1240, behavior: 'instant' });
  });

  it('прямая ссылка на новость: «Все новости» ведёт на список новостей', async () => {
    renderAt('/news/n5');
    await screen.findByRole('heading', { level: 1, name: 'Новость 5' });
    const all = screen.getByRole('link', { name: /Все новости/ });
    expect(all.getAttribute('href')).toBe('/news');
    fireEvent.click(all);
    expect(await screen.findByText('Новость 1')).toBeTruthy();
    expect(probe.where).toBe('/news');
  });

  it('открытая из списка новость ссылается на тот же список', async () => {
    renderAt('/news?page=2&cat=%D0%AD%D0%BA%D0%BE%D0%BB%D0%BE%D0%B3%D0%B8%D1%8F');
    await screen.findByText('Новость 20');
    open('Новость 20');
    await screen.findByRole('heading', { level: 1, name: 'Новость 20' });
    expect(screen.getByRole('link', { name: /Все новости/ }).getAttribute('href')).toBe('/news?page=2&cat=%D0%AD%D0%BA%D0%BE%D0%BB%D0%BE%D0%B3%D0%B8%D1%8F');
    expect(screen.getByRole('link', { name: 'Новости' }).getAttribute('href')).toBe('/news?page=2&cat=%D0%AD%D0%BA%D0%BE%D0%BB%D0%BE%D0%B3%D0%B8%D1%8F');
  });

  it('«Назад» и «Вперёд» несколько раз подряд', async () => {
    renderAt('/news?page=2');
    await screen.findByText('Новость 10');
    open('Новость 13');
    await screen.findByRole('heading', { level: 1, name: 'Новость 13' });
    back();
    await screen.findByText('Новость 10');
    forward();
    expect(await screen.findByRole('heading', { level: 1, name: 'Новость 13' })).toBeTruthy();
    back();
    await screen.findByText('Новость 10');
    expect(probe.where).toBe('/news?page=2');
    forward();
    await screen.findByRole('heading', { level: 1, name: 'Новость 13' });
    expect(probe.where).toBe('/news/n13');
  });
});
