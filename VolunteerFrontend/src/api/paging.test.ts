import { describe, expect, it } from 'vitest';
import { API_MAX_TAKE, fetchAllPages, type ListPage } from './paging';

/** Модель PHP-списка: ORDER BY created_at DESC, take режется до maxTake, totalCount по всей выборке. */
const serverOf = (rows: { id: string }[], maxTake = API_MAX_TAKE) => {
  const calls: { skip: number; take: number }[] = [];
  const fetchPage = async (skip: number, take: number): Promise<ListPage<{ id: string }>> => {
    calls.push({ skip, take });
    return { items: rows.slice(skip, skip + Math.min(take, maxTake)), totalCount: rows.length };
  };
  return { calls, fetchPage };
};
const rows = (n: number, from = 1) => Array.from({ length: n }, (_, i) => ({ id: `r${from + i}` }));

describe('fetchAllPages (FE-3)', () => {
  it.each([0, 100, 101, 150])('%i записей — загружены все, страниц по 100 — столько, сколько нужно', async (n) => {
    const { calls, fetchPage } = serverOf(rows(n));

    const res = await fetchAllPages(fetchPage);

    expect(res.items.map(r => r.id)).toEqual(rows(n).map(r => r.id));
    expect(res.totalCount).toBe(n);
    expect(res.truncated).toBe(false);
    expect(calls).toEqual(Array.from({ length: Math.max(1, Math.ceil(n / 100)) }, (_, i) => ({ skip: i * 100, take: 100 })));
  });

  it('сервер режет take сильнее, чем просили — догрузка идёт по фактическому числу записей', async () => {
    const { calls, fetchPage } = serverOf(rows(150), 40);

    const res = await fetchAllPages(fetchPage);

    expect(res.items).toHaveLength(150);
    expect(calls.map(c => c.skip)).toEqual([0, 40, 80, 120]);
  });

  it('сбой второй страницы — сбой всей загрузки, а не первые 100 под видом полного списка', async () => {
    const data = rows(150);
    const fetchPage = async (skip: number, take: number) => {
      if (skip > 0) throw new Error('500');
      return { items: data.slice(skip, skip + take), totalCount: data.length };
    };

    await expect(fetchAllPages(fetchPage)).rejects.toThrow('500');
  });

  it('ответ без items — ошибка, а не пустой список', async () => {
    const fetchPage = async () => ({ totalCount: 5 }) as unknown as ListPage<{ id: string }>;

    await expect(fetchAllPages(fetchPage)).rejects.toThrow(/Некорректный ответ/);
  });

  it('новая публикация между запросами сдвигает выборку — запись не дублируется', async () => {
    const data = rows(150, 2);
    let first = true;
    const fetchPage = async (skip: number, take: number) => {
      const page = { items: data.slice(skip, skip + take), totalCount: data.length };
      if (first) { first = false; data.unshift({ id: 'r1' }); } // после первой страницы сверху появилась новая
      return page;
    };

    const res = await fetchAllPages(fetchPage);

    expect(new Set(res.items.map(r => r.id)).size).toBe(res.items.length);
    expect(res.items.map(r => r.id)).toContain('r151'); // самая старая не потерялась
  });

  it('больше предела — догрузка остановлена, результат помечен как неполный', async () => {
    const { calls, fetchPage } = serverOf(rows(260));

    const res = await fetchAllPages(fetchPage, 250);

    expect(res.items).toHaveLength(250);
    expect(res.totalCount).toBe(260);
    expect(res.truncated).toBe(true);
    expect(calls.map(c => c.take)).toEqual([100, 100, 50]);
  });

  it('пустая страница при totalCount больше загруженного — цикл заканчивается', async () => {
    const fetchPage = async (skip: number) => ({ items: skip === 0 ? rows(10) : [], totalCount: 50 });

    const res = await fetchAllPages(fetchPage);

    expect(res.items).toHaveLength(10);
    expect(res.truncated).toBe(false);
  });

  it('некорректный предел — RangeError до запроса', async () => {
    const { calls, fetchPage } = serverOf(rows(5));

    await expect(fetchAllPages(fetchPage, 0)).rejects.toBeInstanceOf(RangeError);
    expect(calls).toEqual([]);
  });
});
