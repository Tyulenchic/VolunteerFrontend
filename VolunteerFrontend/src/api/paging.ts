/**
 * Наибольший take, который PHP API отдаёт за один запрос (Paging::MAX_TAKE в volunteer-pmr-api):
 * больший take сервер молча режет до этого значения.
 */
export const API_MAX_TAKE = 100;

/**
 * Предел для экранов, которые ищут и фильтруют по всему списку у себя (афиша, новости):
 * дальше список не догружается, а экран честно пишет, что показана только часть.
 */
export const LOAD_ALL_MAX_ITEMS = 1000;

export interface ListPage<T> {
  items: T[];
  totalCount: number;
}

export interface AllPagesResult<T> {
  items: T[];
  /** Сколько записей всего, по последнему ответу сервера. */
  totalCount: number;
  /** true — догрузка остановлена на пределе maxItems, загружены не все записи. */
  truncated: boolean;
}

/**
 * Загружает список целиком, страницами по API_MAX_TAKE, пока не наберётся totalCount.
 * Сбой любой страницы — сбой всей загрузки (исключение уходит вызывающему), чтобы экран
 * показал ошибку, а не часть списка под видом полного. Запись, сдвинутая между страницами
 * новой публикацией, не дублируется.
 */
export async function fetchAllPages<T extends { id: string }>(
  fetchPage: (skip: number, take: number) => Promise<ListPage<T>>,
  maxItems: number = LOAD_ALL_MAX_ITEMS,
): Promise<AllPagesResult<T>> {
  if (!Number.isInteger(maxItems) || maxItems < 1) throw new RangeError(`maxItems должен быть целым ≥ 1, получено ${maxItems}`);
  const byId = new Map<string, T>();
  let skip = 0;
  for (;;) {
    const page = await fetchPage(skip, Math.min(API_MAX_TAKE, maxItems - skip));
    if (!page || !Array.isArray(page.items) || typeof page.totalCount !== 'number') {
      throw new Error(`Некорректный ответ списка: skip=${skip}`);
    }
    const { totalCount } = page;
    for (const item of page.items) if (!byId.has(item.id)) byId.set(item.id, item);
    skip += page.items.length;
    if (page.items.length === 0 || skip >= totalCount) {
      return { items: [...byId.values()], totalCount, truncated: false };
    }
    if (skip >= maxItems) {
      return { items: [...byId.values()], totalCount, truncated: true };
    }
  }
}
