/** Страница списка с API: элементы и сколько их всего (`totalCount`). */
export interface PageOf<T> { items: T[]; totalCount: number; }

/** Размер одной страницы: столько API отдаёт за запрос. */
export const PAGE_SIZE = 100;
/** Предохранитель от бесконечной догрузки, если API ошибётся в totalCount: 50 страниц — 5000 записей. */
const MAX_PAGES = 50;

/**
 * Загружает список целиком, страницами по PAGE_SIZE (FE-3: раньше бралась только первая сотня,
 * и 101-я запись не появлялась ни в списке, ни в поиске, ни в календаре).
 * Останавливается, когда собрано totalCount записей или страница пришла неполной.
 * Ошибка любой страницы уходит наверх: страница покажет «Не удалось загрузить», а не обрезанный список.
 */
export async function fetchAllPages<T>(fetchPage: (skip: number, take: number) => Promise<PageOf<T>>): Promise<T[]> {
  const all: T[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await fetchPage(all.length, PAGE_SIZE);
    all.push(...res.items);
    if (res.items.length < PAGE_SIZE || all.length >= res.totalCount) break;
  }
  return all;
}
