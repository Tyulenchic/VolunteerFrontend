import { useEffect, useId, useRef, useState } from 'react';
import type { HiddenColumns } from '../../hooks/useHiddenColumns';

/**
 * Кнопка «Столбцы» с выпадающим списком галочек: снятая галочка скрывает столбец таблицы, поставленная — возвращает.
 * Выбор запоминается в браузере (useHiddenColumns). Последний видимый столбец снять нельзя.
 */
export function ColumnsToggle({ state, label = 'Столбцы' }: { state: HiddenColumns; label?: string }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const { columns, shown, toggle, showAll, hiddenCount, shownCount } = state;

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); button.current?.focus(); } };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', onKey, true);
    root.current?.querySelector<HTMLInputElement>('input:not(:disabled)')?.focus();
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', onKey, true); };
  }, [open]);

  return (
    <div ref={root} className="relative inline-block">
      <button ref={button} type="button" className="btn btn-secondary" aria-expanded={open} aria-controls={open ? panelId : undefined}
        onClick={() => setOpen(o => !o)}>
        <i className="fas fa-table-columns" aria-hidden />
        {label}{hiddenCount > 0 && <span className="meta">· скрыто {hiddenCount}</span>}
      </button>
      {open && (
        <div id={panelId} role="group" aria-label="Показывать столбцы"
          className="admin-modal glass absolute right-0 z-30 mt-2 w-60 rounded-card border border-line-strong shadow-pop p-1.5">
          <p className="px-2.5 pt-1 pb-1.5 meta">Показывать столбцы</p>
          {columns.map(c => {
            const on = shown(c.key);
            const last = on && shownCount <= 1;
            return (
              <label key={c.key} title={last ? 'Должен остаться хотя бы один столбец' : undefined}
                className={`flex items-center gap-2.5 px-2.5 py-1.5 rounded-control text-[13px] ${last ? 'opacity-60' : 'cursor-pointer hover:bg-surface-3'} text-ink-700`}>
                <input type="checkbox" checked={on} disabled={last} onChange={() => toggle(c.key)} />
                {c.label}
              </label>
            );
          })}
          {hiddenCount > 0 && (
            <button type="button" onClick={showAll}
              className="mt-1 w-full px-2.5 py-1.5 rounded-control text-left text-[13px] text-brand-700 hover:bg-surface-3">
              Показать все
            </button>
          )}
        </div>
      )}
    </div>
  );
}
