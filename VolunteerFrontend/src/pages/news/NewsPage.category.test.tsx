import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

vi.mock('../../api/news', () => ({ newsApi: { getActual: vi.fn(), getById: vi.fn() } }));

import { newsApi } from '../../api/news';
import { NewsPage } from './NewsPage';

const getActual = newsApi.getActual as unknown as ReturnType<typeof vi.fn>;
const news = (id: number, extra: object = {}) => ({ id: `n${id}`, title: `Новость ${id}`, summary: '', content: 'Текст', createdAt: '2026-12-01T10:00:00Z', ...extra });

async function open(items: object[], url = '/news') {
  localStorage.clear();
  getActual.mockResolvedValue({ items, totalCount: items.length });
  render(<MemoryRouter initialEntries={[url]}><NewsPage /></MemoryRouter>);
  await screen.findByText(/^Найдено/);
}
const titles = () => screen.queryAllByRole('heading', { level: 3 }).map(h => h.textContent);

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('Новости: метка и фильтр по категории из ответа API', () => {
  it.each(['cards', 'portrait'])('вид %s: фильтр находит категорию и с пробелами по краям, метка есть только у новостей с категорией', async view => {
    await open([news(1, { category: 'Экология' }), news(2, { category: ' Экология ' }), news(3, { category: null }), news(4, { category: '  ' })], `/news?view=${view}`);
    expect(document.querySelectorAll('article span.rounded-full')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Экология 2' }));
    expect(titles()).toEqual(['Новость 1', 'Новость 2']);
  });

  it('старый API без поля category: список виден, фильтра и меток нет', async () => {
    await open([news(1), news(2)]);
    expect(titles()).toEqual(['Новость 1', 'Новость 2']);
    expect(screen.queryByRole('button', { name: /^Все/ })).toBeNull();
  });

  it('категории из адреса больше нет: «Все» возвращает полный список', async () => {
    await open([news(1), news(2)], '/news?cat=Экология');
    expect(titles()).toEqual(['Ничего не найдено']);
    fireEvent.click(screen.getByRole('button', { name: 'Все 2' }));
    expect(titles()).toEqual(['Новость 1', 'Новость 2']);
  });
});
