import { describe, expect, it, vi } from 'vitest';
import { PAGE_SIZE, fetchAllPages, type PageOf } from './fetchAllPages';

/** Сервер с `total` записями: отдаёт срез skip..skip+take, как /api/events/actual и /api/news/actual. */
function server(total: number) {
  const rows = Array.from({ length: total }, (_, i) => i + 1);
  return vi.fn(async (skip: number, take: number): Promise<PageOf<number>> => ({ items: rows.slice(skip, skip + take), totalCount: total }));
}

describe('fetchAllPages (FE-3)', () => {
  it.each([
    [0, 1],
    [100, 1],
    [101, 2],
    [150, 2],
  ])('%i записей — все загружены за %i запрос(а)', async (total, requests) => {
    const fetchPage = server(total);

    const all = await fetchAllPages(fetchPage);

    expect(all).toHaveLength(total);
    expect(all).toEqual(Array.from({ length: total }, (_, i) => i + 1));
    expect(fetchPage).toHaveBeenCalledTimes(requests);
    if (total > PAGE_SIZE) expect(all[100]).toBe(101); // 101-я запись на месте
  });

  it('просит следующие страницы с правильным сдвигом', async () => {
    const fetchPage = server(250);
    await fetchAllPages(fetchPage);
    expect(fetchPage.mock.calls).toEqual([[0, 100], [100, 100], [200, 100]]);
  });

  it('не зацикливается, если totalCount больше, чем записей на самом деле', async () => {
    const fetchPage = vi.fn(async (skip: number) => ({ items: skip === 0 ? [1, 2, 3] : [], totalCount: 1000 }));
    expect(await fetchAllPages(fetchPage)).toEqual([1, 2, 3]);
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  it('сбой любой страницы — ошибка, а не обрезанный список', async () => {
    const fetchPage = vi.fn(async (skip: number) => {
      if (skip > 0) throw new Error('500');
      return { items: Array.from({ length: 100 }, (_, i) => i), totalCount: 150 };
    });
    await expect(fetchAllPages(fetchPage)).rejects.toThrow('500');
  });
});
