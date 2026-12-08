import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAdminPref } from '../../utils/adminPrefs';

/** Пункт меню в плоском виде: для поиска и панели «Скрытые разделы». */
export interface FlatNavItem { to: string; icon: string; label: string; group: string; }

const isStringList = (v: unknown): v is string[] => Array.isArray(v) && v.every(x => typeof x === 'string');

/**
 * Скрытые пункты меню текущего администратора (у кабинета организатора — свой список).
 * Скрытие меняет только меню: страница, её адрес и права доступа остаются прежними.
 */
export function useHiddenNav(scope: string) {
  const [hidden, setHidden] = useAdminPref<string[]>(`nav.hidden.${scope}`, [], isStringList);
  const set = useMemo(() => new Set(hidden), [hidden]);
  return {
    isHidden: (to: string) => set.has(to),
    hide: (to: string) => { if (!set.has(to)) setHidden([...hidden, to]); },
    restore: (to: string) => setHidden(hidden.filter(h => h !== to)),
    restoreAll: () => setHidden([]),
    hidden,
  };
}

/** «Ёлка» и «елка», регистр и лишние пробелы не важны. */
export const normalizeQuery = (s: string) => s.toLocaleLowerCase('ru').replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();

export function matchNav(items: FlatNavItem[], query: string): FlatNavItem[] {
  const q = normalizeQuery(query);
  if (!q) return [];
  const byLabel = items.filter(i => normalizeQuery(i.label).includes(q));
  // Сначала совпадения по названию (начало слова — выше), потом — по названию группы.
  const starts = (i: FlatNavItem) => normalizeQuery(i.label).split(' ').some(w => w.startsWith(q));
  byLabel.sort((a, b) => Number(starts(b)) - Number(starts(a)));
  const byGroup = items.filter(i => !byLabel.includes(i) && normalizeQuery(i.group).includes(q));
  return [...byLabel, ...byGroup];
}

/**
 * Панель «Скрытые разделы»: список скрытых пунктов с поиском, переход к разделу, возврат одного или всех.
 * Выезжает рядом с меню, закрывается по Esc, крестику или щелчку мимо.
 */
export function HiddenSectionsPanel({ items, onRestore, onRestoreAll, onClose, left }: {
  items: FlatNavItem[];
  onRestore: (to: string) => void;
  onRestoreAll: () => void;
  onClose: () => void;
  /** Отступ слева на компьютере (ширина меню). */
  left: number;
}) {
  const [query, setQuery] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const shown = query.trim() ? matchNav(items, query) : items;

  useEffect(() => { input.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); onClose(); } };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <>
      <div className="fixed inset-0 z-[55] bg-black/40 anim-backdrop" onClick={onClose} aria-hidden />
      <div ref={panel} role="dialog" aria-modal="true" aria-label="Скрытые разделы" style={{ ['--nav-left' as string]: `${left}px` }}
        className="hidden-panel glass fixed inset-y-0 left-0 lg:left-[var(--nav-left)] z-[56] w-[320px] max-w-[92vw] border-r border-line-strong shadow-pop flex flex-col">
        <div className="flex items-center gap-2 h-14 px-4 border-b border-line shrink-0">
          <i className="fas fa-eye-slash text-ink-400 text-[13px]" aria-hidden />
          <h2 className="text-[14px] font-semibold text-ink-900">Скрытые разделы</h2>
          <span className="text-[12px] text-ink-400 tabular-nums">{items.length}</span>
          <button type="button" onClick={onClose} className="icon-btn ml-auto" aria-label="Закрыть"><i className="fas fa-xmark" /></button>
        </div>
        <div className="p-3 border-b border-line">
          <div className="relative">
            <i className="fas fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-[11px] text-ink-400 pointer-events-none" aria-hidden />
            <input ref={input} type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Поиск по скрытым…"
              aria-label="Поиск по скрытым разделам" className="w-full h-9 pl-8 pr-3 text-[13px]" />
          </div>
        </div>
        <ul className="flex-1 overflow-y-auto scroll-soft p-2 space-y-0.5">
          {items.length === 0 ? (
            <li className="px-3 py-8 text-center text-[13px] text-ink-500 leading-relaxed">
              Скрытых разделов нет.<br />Наведите на пункт меню и нажмите <i className="fas fa-eye-slash text-[11px] mx-0.5" aria-hidden /><span className="sr-only">значок «скрыть»</span>, чтобы убрать его отсюда.
            </li>
          ) : shown.length === 0 ? (
            <li className="px-3 py-8 text-center text-[13px] text-ink-500">Ничего не найдено</li>
          ) : shown.map(item => (
            <li key={item.to} className="group flex items-center gap-2 rounded-control hover:bg-white/5 pr-1">
              <Link to={item.to} onClick={onClose} className="flex flex-1 min-w-0 items-center gap-3 h-11 px-3 no-underline text-ink-700 hover:text-ink-900">
                <i className={`fas ${item.icon} w-4 text-center text-[13px] text-ink-400`} aria-hidden />
                <span className="min-w-0">
                  <span className="block text-[13.5px] font-medium truncate">{item.label}</span>
                  <span className="block text-[11px] text-ink-400 truncate">{item.group}</span>
                </span>
              </Link>
              <button type="button" onClick={() => onRestore(item.to)} className="btn btn-secondary btn-sm shrink-0" aria-label={`Вернуть в меню: ${item.label}`}>
                <i className="fas fa-eye text-[11px]" aria-hidden />Вернуть
              </button>
            </li>
          ))}
        </ul>
        {items.length > 0 && (
          <div className="p-3 border-t border-line">
            <button type="button" onClick={onRestoreAll} className="btn btn-secondary btn-sm w-full"><i className="fas fa-rotate-left text-[11px]" aria-hidden />Вернуть все</button>
          </div>
        )}
      </div>
    </>
  );
}
