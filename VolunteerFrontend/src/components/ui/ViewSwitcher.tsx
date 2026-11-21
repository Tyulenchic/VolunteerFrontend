import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

/**
 * Переключатель вида списка («Вид ▾») — как меню «Просмотреть» в проводнике: кнопка с текущим видом и выпадающий список
 * вариантов с иконками, у выбранного — точка. Выбор запоминается в браузере (useViewMode).
 */
export interface ViewOption<T extends string> { value: T; label: string; hint?: string; icon: ReactNode }

export function ViewSwitcher<T extends string>({ value, options, onChange, label = 'Вид' }: {
  value: T; options: ViewOption<T>[]; onChange: (v: T) => void; label?: string;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const menuId = useId();
  const current = options.find(o => o.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', outside);
    // фокус на выбранный пункт, чтобы стрелки работали сразу
    items.current[Math.max(0, options.findIndex(o => o.value === value))]?.focus();
    return () => document.removeEventListener('pointerdown', outside);
  }, [open, options, value]);

  const close = () => { setOpen(false); button.current?.focus(); };
  const pick = (v: T) => { onChange(v); close(); };
  const onMenuKey = (e: KeyboardEvent) => {
    const i = items.current.findIndex(el => el === document.activeElement);
    const move = (to: number) => { e.preventDefault(); items.current[(to + options.length) % options.length]?.focus(); };
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowDown') move(i + 1);
    else if (e.key === 'ArrowUp') move(i - 1);
    else if (e.key === 'Home') move(0);
    else if (e.key === 'End') move(options.length - 1);
    else if (e.key === 'Tab') setOpen(false);
  };

  return (
    <div ref={root} className="relative inline-block">
      <button ref={button} type="button" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined}
        onClick={() => setOpen(o => !o)}
        onKeyDown={e => { if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); } }}
        className="inline-flex h-9 items-center gap-2 rounded-lg border-[1.5px] border-vol-ctrl bg-vol-surface px-3 text-[13px] font-medium text-vol-fg hover:border-vol-accent hover:text-vol-accent">
        <span className="grid h-4 w-4 place-items-center" aria-hidden>{current.icon}</span>
        <span>{label}: {current.label}</span>
        <svg viewBox="0 0 12 12" className={`h-3 w-3 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      {open && (
        <div id={menuId} role="menu" aria-label={label} onKeyDown={onMenuKey}
          className="absolute right-0 z-30 mt-2 w-64 rounded-xl border border-vol-line bg-vol-surface p-1.5 shadow-[0_18px_40px_-16px_rgba(11,32,56,.35)]">
          {options.map((o, i) => {
            const on = o.value === value;
            return (
              <button key={o.value} ref={el => { items.current[i] = el; }} type="button" role="menuitemradio" aria-checked={on}
                onClick={() => pick(o.value)}
                className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left outline-none hover:bg-vol-accent-soft focus-visible:bg-vol-accent-soft ${on ? 'text-vol-accent' : 'text-vol-fg'}`}>
                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${on ? 'bg-vol-accent' : 'bg-transparent'}`} aria-hidden />
                <span className="grid h-5 w-5 shrink-0 place-items-center" aria-hidden>{o.icon}</span>
                <span className="min-w-0">
                  <span className="block text-[13.5px] font-medium">{o.label}</span>
                  {o.hint && <span className="block text-[12px] text-vol-muted">{o.hint}</span>}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Вид списка, запомненный в браузере под ключом `view.<key>`. Без доступа к хранилищу просто не запоминается. */
export function useViewMode<T extends string>(key: string, allowed: readonly T[], fallback: T): [T, (v: T) => void] {
  const storageKey = 'view.' + key;
  const [mode, setMode] = useState<T>(() => {
    try {
      const saved = localStorage.getItem(storageKey) as T | null;
      return saved && allowed.includes(saved) ? saved : fallback;
    } catch { return fallback; }
  });
  const set = (v: T) => {
    setMode(v);
    try { localStorage.setItem(storageKey, v); } catch { /* хранилище недоступно: вид действует до перезагрузки */ }
  };
  return [mode, set];
}

const svg = (children: ReactNode) => (
  <svg viewBox="0 0 20 20" className="h-full w-full" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">{children}</svg>
);
/** Иконки вариантов вида. */
export const VIEW_ICONS = {
  tickets: svg(<><rect x="2.5" y="4" width="15" height="5" rx="1.2" /><rect x="2.5" y="11" width="15" height="5" rx="1.2" /><path d="M7 4v5M7 11v5" strokeDasharray="1.2 1.6" /></>),
  portrait: svg(<><rect x="2.5" y="2.5" width="6.5" height="8" rx="1.2" /><rect x="11" y="2.5" width="6.5" height="8" rx="1.2" /><rect x="2.5" y="12.5" width="6.5" height="5" rx="1.2" /><rect x="11" y="12.5" width="6.5" height="5" rx="1.2" /></>),
  cards: svg(<><rect x="2.5" y="3" width="6.5" height="14" rx="1.2" /><rect x="11" y="3" width="6.5" height="14" rx="1.2" /><path d="M2.5 8h6.5M11 8h6.5" /></>),
};
