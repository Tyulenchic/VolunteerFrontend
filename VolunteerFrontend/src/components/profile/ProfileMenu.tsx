import { useEffect, useRef, useState } from 'react';

export interface ProfileMenuItem {
  key: string;
  label: string;
  icon: string;
  onSelect: () => void;
  danger?: boolean;
}

/**
 * Светлое меню под кнопкой-шестерёнкой в шапке профиля. Закрывается кликом мимо, Esc и Tab;
 * стрелки ↑/↓ ходят по пунктам, фокус после закрытия возвращается на кнопку.
 */
export function ProfileMenu({ items, label = 'Настройки профиля', icon = 'fa-gear', buttonClassName = 'vol-profile-btn is-icon', className = '' }: {
  items: ProfileMenuItem[];
  label?: string;
  /** Значок кнопки (класс Font Awesome); у карточек в списках — «…». */
  icon?: string;
  buttonClassName?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setOpen(false); btn.current?.focus(); }
      if (e.key === 'Tab') setOpen(false);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const list = Array.from(box.current?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? []);
        const i = list.indexOf(document.activeElement as HTMLElement);
        list[(i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length]?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    box.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus();
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  return (
    <div ref={box} className={`relative ${className}`}>
      <button ref={btn} type="button" className={buttonClassName} aria-label={label} aria-haspopup="menu" aria-expanded={open}
        onClick={e => { e.preventDefault(); e.stopPropagation(); setOpen(o => !o); }}>
        <i className={`fas ${icon}`} aria-hidden />
      </button>
      {open && (
        <div role="menu" aria-label={label}
          className="absolute right-0 top-[calc(100%+8px)] z-30 w-64 overflow-hidden rounded-2xl border border-vol-line bg-vol-surface p-1.5 shadow-[0_24px_48px_-20px_rgba(11,32,56,.45)]">
          {items.map(it => (
            <button key={it.key} type="button" role="menuitem" onClick={e => { e.stopPropagation(); setOpen(false); it.onSelect(); }}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-ctrl font-medium outline-none transition focus-visible:bg-vol-bg ${
                it.danger ? 'text-vol-warn hover:bg-red-50' : 'text-vol-fg hover:bg-vol-bg'}`}>
              <i className={`fas ${it.icon} w-4 text-center ${it.danger ? '' : 'text-primary'}`} aria-hidden />{it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
