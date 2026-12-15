import { useCallback, useMemo } from 'react';
import { useAdminPref } from '../utils/adminPrefs';

/** Столбец таблицы, который можно скрыть. key — постоянный (по нему запоминается выбор), label — подпись в меню. */
export interface ColumnDef { key: string; label: string }

export interface HiddenColumns {
  columns: ColumnDef[];
  /** Показан ли столбец. */
  shown: (key: string) => boolean;
  /** Скрыть или показать; последний видимый столбец скрыть нельзя. */
  toggle: (key: string) => void;
  /** Показать все столбцы. */
  showAll: () => void;
  hiddenCount: number;
  /** Сколько столбцов из списка видно (для colSpan). */
  shownCount: number;
}

const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every(x => typeof x === 'string');

/**
 * Скрытые столбцы таблицы, запомненные в браузере для текущего пользователя (localStorage, ключ `columns.<tableKey>`).
 * Неизвестные ключи (столбец убрали из кода) игнорируются; хотя бы один столбец всегда остаётся видимым.
 */
export function useHiddenColumns(tableKey: string, columns: ColumnDef[]): HiddenColumns {
  const [saved, setSaved] = useAdminPref<string[]>(`columns.${tableKey}`, [], isStringArray);
  const keys = columns.map(c => c.key).join('|');
  const hidden = useMemo(() => {
    const known = new Set(keys.split('|'));
    const h = new Set(saved.filter(k => known.has(k)));
    // Если в сохранённом всё скрыто (например, столбцы переименовали), показываем всё.
    return h.size >= known.size ? new Set<string>() : h;
  }, [saved, keys]);

  const shown = useCallback((key: string) => !hidden.has(key), [hidden]);
  const toggle = useCallback((key: string) => {
    const next = new Set(hidden);
    if (next.has(key)) next.delete(key);
    else if (columns.length - next.size > 1) next.add(key);
    else return;
    setSaved([...next]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hidden, keys, setSaved]);
  const showAll = useCallback(() => setSaved([]), [setSaved]);

  return { columns, shown, toggle, showAll, hiddenCount: hidden.size, shownCount: columns.length - hidden.size };
}
