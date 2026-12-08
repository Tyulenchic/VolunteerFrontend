import { useCallback, useMemo, useState } from 'react';

/**
 * Выделение записей списка: отдельные записи, вся страница или все результаты текущего фильтра.
 *
 * - Отмеченные записи хранятся по id, поэтому выделение переживает переход по страницам и смену размера страницы.
 * - «Все результаты» хранится как режим с исключениями (снятые вручную галочки), а не как загруженный список:
 *   id всех записей запрашиваются только в момент действия.
 * - При смене фильтра или поиска выделение сбрасывается: «все результаты» относились к прежнему фильтру,
 *   а отмеченные записи могли бы уйти из вида — действовать над невидимыми выбранными записями опасно.
 */
export interface Selection {
  /** Режим выбора включён кнопкой «Выбрать». Хранится отдельно от выбранных id. */
  isSelectionMode: boolean;
  /** Включить режим выбора (галочки и панель действий). */
  enterSelectionMode: () => void;
  /** Выйти из режима: выбранное сбрасывается, галочки и панель скрываются. */
  exitSelectionMode: () => void;
  /** Сколько записей выбрано (для режима «все результаты» — с учётом total и исключений). */
  count: number;
  /** Выбраны все результаты фильтра. */
  allMatching: boolean;
  active: boolean;
  isSelected: (id: string) => boolean;
  toggle: (id: string) => void;
  /** Состояние галочки «вся страница» для этих id. */
  pageState: (ids: string[]) => 'none' | 'some' | 'all';
  togglePage: (ids: string[]) => void;
  selectAllMatching: () => void;
  clear: () => void;
  /** Явно выбранные id (режим «все результаты» — пусто). */
  ids: string[];
  /** Снятые вручную в режиме «все результаты». */
  excluded: string[];
}

interface State { key: string; ids: Set<string>; all: boolean; excluded: Set<string>; }
const fresh = (key: string): State => ({ key, ids: new Set(), all: false, excluded: new Set() });

export function useSelection(filterKey: string, total: number): Selection {
  const [raw, setRaw] = useState<State>(() => fresh(filterKey));
  // Режим выбора — отдельное состояние: смена фильтра очищает выбранное, но не выключает режим.
  const [isSelectionMode, setSelectionMode] = useState(false);
  // Производное состояние вместо эффекта: смена фильтра сразу даёт пустое выделение, без лишнего кадра.
  const state = raw.key === filterKey ? raw : fresh(filterKey);
  const update = useCallback((fn: (s: State) => State) => setRaw(prev => fn(prev.key === filterKey ? prev : fresh(filterKey))), [filterKey]);

  const isSelected = useCallback((id: string) => (state.all ? !state.excluded.has(id) : state.ids.has(id)), [state]);

  const toggle = useCallback((id: string) => update(s => {
    if (s.all) {
      const excluded = new Set(s.excluded);
      if (excluded.has(id)) excluded.delete(id); else excluded.add(id);
      return { ...s, excluded };
    }
    const ids = new Set(s.ids);
    if (ids.has(id)) ids.delete(id); else ids.add(id);
    return { ...s, ids };
  }), [update]);

  const pageState = useCallback((pageIds: string[]) => {
    if (pageIds.length === 0) return 'none' as const;
    const n = pageIds.filter(isSelected).length;
    return n === 0 ? 'none' as const : n === pageIds.length ? 'all' as const : 'some' as const;
  }, [isSelected]);

  const togglePage = useCallback((pageIds: string[]) => update(s => {
    const sel = (id: string) => (s.all ? !s.excluded.has(id) : s.ids.has(id));
    const everyOn = pageIds.length > 0 && pageIds.every(sel);
    if (s.all) {
      const excluded = new Set(s.excluded);
      pageIds.forEach(id => (everyOn ? excluded.add(id) : excluded.delete(id)));
      return { ...s, excluded };
    }
    const ids = new Set(s.ids);
    pageIds.forEach(id => (everyOn ? ids.delete(id) : ids.add(id)));
    return { ...s, ids };
  }), [update]);

  const selectAllMatching = useCallback(() => update(s => ({ ...s, ids: new Set(), all: true, excluded: new Set() })), [update]);
  const clear = useCallback(() => setRaw(fresh(filterKey)), [filterKey]);
  const enterSelectionMode = useCallback(() => setSelectionMode(true), []);
  const exitSelectionMode = useCallback(() => { setRaw(fresh(filterKey)); setSelectionMode(false); }, [filterKey]);

  const count = state.all ? Math.max(0, total - state.excluded.size) : state.ids.size;
  return useMemo(() => ({
    isSelectionMode, enterSelectionMode, exitSelectionMode,
    count,
    allMatching: state.all,
    active: count > 0,
    isSelected, toggle, pageState, togglePage, selectAllMatching, clear,
    ids: state.all ? [] : [...state.ids],
    excluded: [...state.excluded],
  }), [isSelectionMode, enterSelectionMode, exitSelectionMode, count, state, isSelected, toggle, pageState, togglePage, selectAllMatching, clear]);
}
