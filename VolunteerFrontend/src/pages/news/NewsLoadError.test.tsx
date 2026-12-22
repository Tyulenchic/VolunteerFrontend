import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

vi.mock('../../api/news', () => ({ newsApi: { getActual: vi.fn() } }));

import { newsApi } from '../../api/news';
import { NewsPage } from './NewsPage';
import { News } from '../home/sections/News';

const getActual = newsApi.getActual as unknown as ReturnType<typeof vi.fn>;
const ERROR = /Не удалось загрузить новости/;

const item = {
  id: 1, title: 'Субботник в парке', summary: 'Убираем аллеи', content: 'Текст',
  category: 'События', publishedAt: '2026-12-01T10:00:00Z', createdAt: '2026-12-01T10:00:00Z',
};

// Ошибка сервера не должна выглядеть как «новостей нет»: показываем ошибку и «Повторить».
describe('новости: ошибка загрузки', () => {
  beforeEach(() => getActual.mockReset());
  afterEach(cleanup);

  it('страница «Новости» показывает ошибку и после «Повторить» загружает список', async () => {
    getActual.mockRejectedValueOnce(new Error('500')).mockResolvedValueOnce({ items: [item], totalCount: 1 });
    render(<MemoryRouter><NewsPage /></MemoryRouter>);

    expect(await screen.findByText(ERROR)).toBeTruthy();
    expect(screen.queryByText('Ничего не найдено')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Повторить/ }));
    expect(await screen.findByText('Субботник в парке')).toBeTruthy();
    expect(screen.queryByText(ERROR)).toBeNull();
    expect(getActual).toHaveBeenCalledTimes(2);
  });

  it('пустой ответ сервера — по-прежнему «Ничего не найдено»', async () => {
    getActual.mockResolvedValueOnce({ items: [], totalCount: 0 });
    render(<MemoryRouter><NewsPage /></MemoryRouter>);
    expect(await screen.findByText('Ничего не найдено')).toBeTruthy();
    expect(screen.queryByText(ERROR)).toBeNull();
  });

  it('блок на главной показывает ошибку вместо «новостей нет» и умеет повторить', async () => {
    getActual.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce({ items: [item], totalCount: 1 });
    render(<MemoryRouter><News /></MemoryRouter>);

    expect(await screen.findByText(ERROR)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Повторить/ }));
    expect(await screen.findByText('Субботник в парке')).toBeTruthy();
  });
});
