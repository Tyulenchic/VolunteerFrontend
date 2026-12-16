import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useAdminPref } from '../utils/adminPrefs';
import { useLatestRequest, usePaging } from './useListHelpers';

export type PageSize = 50 | 100 | 'all';
export const PAGE_SIZES: PageSize[] = [50, 100, 'all'];
const isPageSize = (v: unknown): v is PageSize => v === 50 || v === 100 || v === 'all';

/** Больше сервер за один запрос не отдаёт (Paging::MAX_TAKE). */
export const CHUNK = 100;
/** «Все» подгружаются порциями при прокрутке, но не больше этого: дальше — уточнить фильтр. */
export const ALL_LIMIT = 5000;
/** Сколько записей можно собрать для действия над «всеми результатами». */
export const RESOLVE_LIMIT = 10000;

export interface Page<T> { items: T[]; total: number; }

interface Options<T> {
  /** Имя списка для запоминания размера страницы (у каждого администратора своё). */
  listKey: string;
  /** Все фильтры и поиск одной строкой: смена — с первой страницы. */
  filterKey: string;
  fetchPage: (skip: number, take: number) => Promise<Page<T>>;
  getId: (item: T) => string;
}

/**
 * Загрузка админского списка с переключателем 50 / 100 / Все.
 *
 * 50 и 100 — обычные страницы. «Все» не грузит базу целиком: первые 100 записей сразу, следующие порции по 100 —
 * когда список докручен до конца, и не больше ALL_LIMIT. Учитываются текущие фильтры и поиск (filterKey).
 */
export function useAdminList<T>({ listKey, filterKey, fetchPage, getId }: Options<T>) {
  const [pageSize, setPageSizePref] = useAdminPref<PageSize>(`pageSize.${listKey}`, 50, isPageSize);
  const all = pageSize === 'all';
  const take = all ? CHUNK : pageSize;
  const [skip, setSkip] = usePaging(`${filterKey}|${pageSize}`);
  const [items, setItems] = useState<T[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const begin = useLatestRequest();
  const fetchRef = useRef(fetchPage);
  const loaded = useRef(0);
  // Последняя функция загрузки (с актуальными фильтрами) и число загруженных строк — для запросов вне рендера.
  useLayoutEffect(() => { fetchRef.current = fetchPage; loaded.current = items.length; });
  const [token, setToken] = useState(0);
  const keepLoaded = useRef(false);

  useEffect(() => {
    const isCurrent = begin();
    const keep = keepLoaded.current;
    keepLoaded.current = false;
    void (async () => {
      setLoading(true);
      setFailed(false);
      try {
        if (!all) {
          const page = await fetchRef.current(skip, take);
          if (!isCurrent()) return;
          // Удалили последние записи последней страницы — переходим на предыдущую существующую.
          if (page.items.length === 0 && skip > 0 && page.total > 0) {
            setSkip(Math.floor((page.total - 1) / take) * take);
            return;
          }
          setItems(page.items);
          setTotal(page.total);
          return;
        }
        // «Все»: после обновления оставляем столько порций, сколько уже было подгружено (минимум одну).
        const want = Math.min(ALL_LIMIT, Math.max(CHUNK, keep ? loaded.current : CHUNK));
        let rows: T[] = [];
        let count = 0;
        do {
          const page = await fetchRef.current(rows.length, CHUNK);
          if (!isCurrent()) return;
          rows = rows.concat(page.items);
          count = page.total;
          if (page.items.length < CHUNK) break;
        } while (rows.length < want && rows.length < count);
        setItems(dedupe(rows, getId));
        setTotal(count);
      } catch (e) {
        if (!isCurrent()) return;
        console.error(`Error loading ${listKey}:`, e);
        setItems([]);
        setTotal(0);
        setFailed(true);
      } finally {
        if (isCurrent()) setLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterKey, skip, pageSize, token]);

  const hasMore = all && items.length < total && items.length < ALL_LIMIT;
  const capped = all && total > ALL_LIMIT && items.length >= ALL_LIMIT;

  const loadMore = useCallback(async () => {
    if (!hasMore || loadingMore || loading) return;
    const isCurrent = begin();
    setLoadingMore(true);
    try {
      const page = await fetchRef.current(items.length, CHUNK);
      if (!isCurrent()) return;
      setItems(prev => dedupe(prev.concat(page.items), getId));
      setTotal(page.total);
    } catch (e) {
      console.error(`Error loading more ${listKey}:`, e);
    } finally {
      if (isCurrent()) setLoadingMore(false);
    }
  }, [hasMore, loadingMore, loading, items.length, begin, getId, listKey]);

  // Все записи, что уже приходили с сервера (по id): чтобы понимать статусы выбранных и на других страницах.
  const [known, setKnown] = useState<Map<string, T>>(() => new Map());
  const [seenItems, setSeenItems] = useState(items);
  if (seenItems !== items) {
    setSeenItems(items);
    setKnown(prev => { const m = new Map(prev); items.forEach(i => m.set(getId(i), i)); return m; });
  }

  const reload = useCallback(() => { keepLoaded.current = true; setToken(t => t + 1); }, []);
  const setPageSize = useCallback((v: PageSize) => setPageSizePref(v), [setPageSizePref]);

  /**
   * id всех записей текущего фильтра — для действия над «всеми результатами». Без самих записей на экране:
   * страницами по 100, не больше RESOLVE_LIMIT.
   */
  const fetchAllIds = useCallback(async (): Promise<string[]> => {
    const ids: string[] = [];
    let count = Infinity;
    while (ids.length < count && ids.length < RESOLVE_LIMIT) {
      const page = await fetchRef.current(ids.length, CHUNK);
      count = page.total;
      page.items.forEach(i => ids.push(getId(i)));
      if (page.items.length < CHUNK) break;
    }
    if (count > RESOLVE_LIMIT) throw new Error(`Слишком много записей (${count}). Уточните фильтр: за раз можно обработать до ${RESOLVE_LIMIT}.`);
    return [...new Set(ids)];
  }, [getId]);

  return { items, setItems, known, total, loading, loadingMore, failed, reload, skip, setSkip, take, pageSize, setPageSize, all, hasMore, capped, loadMore, fetchAllIds };
}

export type AdminList<T> = ReturnType<typeof useAdminList<T>>;

function dedupe<T>(rows: T[], getId: (t: T) => string): T[] {
  const seen = new Set<string>();
  return rows.filter(r => { const id = getId(r); if (seen.has(id)) return false; seen.add(id); return true; });
}
