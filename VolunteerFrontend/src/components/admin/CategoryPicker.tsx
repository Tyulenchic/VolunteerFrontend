import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Spinner } from '../Spinner';
import { useNotification } from '../../context/NotificationContext';
import { adminErrorMessage } from '../../utils/adminErrors';
import { eventCategoriesApi, type EventCategoryOption } from '../../utils/eventCategories';
import { getCategoryColor } from '../../types/event';

interface CategoryPickerProps {
  id: string;
  value: string;
  options: EventCategoryOption[];
  onChange: (value: string) => void;
  /** Администратор может добавлять и удалять свои категории прямо в списке. */
  canManage?: boolean;
  invalid?: boolean;
  describedBy?: string;
}

/** Ограничения названия совпадают с серверными (CustomEventCategory). */
const MIN_NAME = 2;
const MAX_NAME = 40;
/** Высота панели, ниже которой список открывается вверх. */
const PANEL_SPACE = 340;

const normalize = (s: string) => s.trim().replace(/\s+/g, ' ');
const dotClass = (o: EventCategoryOption) => (o.builtIn ? getCategoryColor(o.value) : 'bg-slate-400');

type Row = { kind: 'option'; option: EventCategoryOption } | { kind: 'create'; name: string };

/**
 * Выбор категории мероприятия: свой выпадающий список вместо системного select. Список ограничен по высоте
 * и прокручивается, есть поиск; администратор добавляет категорию из строки поиска и удаляет добавленные
 * (встроенные удалить нельзя, а занятую мероприятиями категорию сервер не даст удалить — покажем почему).
 */
export function CategoryPicker({ id, value, options, onChange, canManage = false, invalid = false, describedBy }: CategoryPickerProps) {
  const { notify } = useNotification();
  const listId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeRaw, setActive] = useState(0);
  const [pos, setPos] = useState<{ left: number; width: number; top?: number; bottom?: number }>({ left: 0, width: 0 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);

  const selected = options.find(o => o.value === value) ?? null;

  const q = normalize(query).toLowerCase();
  const filtered = useMemo(() => (q ? options.filter(o => o.label.toLowerCase().includes(q)) : options), [options, q]);
  const exact = q !== '' && options.some(o => o.label.toLowerCase() === q);
  const rows: Row[] = useMemo(() => {
    const r: Row[] = filtered.map(option => ({ kind: 'option', option }));
    if (canManage && q.length >= MIN_NAME && !exact) r.push({ kind: 'create', name: normalize(query) });
    return r;
  }, [filtered, canManage, q, exact, query]);
  const builtIn = rows.filter(r => r.kind === 'option' && r.option.builtIn);
  const custom = rows.filter(r => r.kind === 'option' && !r.option.builtIn);
  const createRow = rows.find(r => r.kind === 'create');
  // После удаления строк подсвеченная может оказаться за концом списка.
  const active = Math.min(activeRaw, Math.max(rows.length - 1, 0));

  const place = useCallback(() => {
    const t = triggerRef.current;
    if (!t) return;
    const r = t.getBoundingClientRect();
    const width = Math.max(r.width, 280);
    const left = Math.min(r.left, window.innerWidth - width - 8);
    const below = window.innerHeight - r.bottom;
    setPos(below < PANEL_SPACE && r.top > below
      ? { left, width, bottom: window.innerHeight - r.top + 6 }
      : { left, width, top: r.bottom + 6 });
  }, []);

  const close = useCallback((focusTrigger = true) => {
    setOpen(false);
    setQuery('');
    setConfirming(null);
    setError(null);
    if (focusTrigger) triggerRef.current?.focus({ preventScroll: true });
  }, []);

  const openPanel = () => {
    place();
    setOpen(true);
    setError(null);
    const i = options.findIndex(o => o.value === value);
    setActive(i >= 0 ? i : 0);
  };

  useLayoutEffect(() => { if (open) searchRef.current?.focus({ preventScroll: true }); }, [open]);

  // Окно формы прокручивается — панель едет вместе с полем; клик мимо закрывает.
  useEffect(() => {
    if (!open) return;
    const onScroll = (e: Event) => { if (!panelRef.current?.contains(e.target as Node)) place(); };
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!panelRef.current?.contains(t) && !triggerRef.current?.contains(t)) close(false);
    };
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', place);
    document.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', place);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open, place, close]);

  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector<HTMLElement>(`[data-row="${active}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [active, open]);

  const choose = (v: string) => { onChange(v); close(); };

  const create = async (raw: string) => {
    const name = normalize(raw);
    if (name.length < MIN_NAME) { setError(`Название категории — не короче ${MIN_NAME} символов`); return; }
    setBusy(true);
    setError(null);
    try {
      const created = await eventCategoriesApi.create(name);
      notify(`Категория «${created.label}» добавлена`);
      choose(created.value);
    } catch (err) {
      setError(adminErrorMessage(err, 'Не удалось добавить категорию. Попробуйте ещё раз.'));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (o: EventCategoryOption) => {
    setBusy(true);
    setError(null);
    try {
      await eventCategoriesApi.remove(o.value);
      setConfirming(null);
      if (o.value === value) onChange('');
      notify(`Категория «${o.label}» удалена`);
      searchRef.current?.focus({ preventScroll: true });
    } catch (err) {
      setError(adminErrorMessage(err, 'Не удалось удалить категорию. Попробуйте ещё раз.'));
      setConfirming(null);
    } finally {
      setBusy(false);
    }
  };

  const activate = (row: Row | undefined) => {
    if (!row) return;
    if (row.kind === 'option') choose(row.option.value);
    else void create(row.name);
  };

  const onPanelKey = (e: ReactKeyboardEvent) => {
    // Esc закрывает только список, а не всё окно формы.
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (confirming) { setConfirming(null); searchRef.current?.focus(); } else close();
      return;
    }
    // Tab уводит фокус обратно на поле: иначе ловушка фокуса окна перекинет его в начало формы.
    if (e.key === 'Tab') { e.preventDefault(); close(); return; }
    if (confirming || e.target !== searchRef.current) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => (a + 1) % Math.max(rows.length, 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => (a - 1 + rows.length) % Math.max(rows.length, 1)); }
    else if (e.key === 'Home') { e.preventDefault(); setActive(0); }
    else if (e.key === 'End') { e.preventDefault(); setActive(Math.max(rows.length - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (!busy) activate(rows[active]); }
  };

  const onTriggerKey = (e: ReactKeyboardEvent) => {
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); openPanel(); }
  };

  const rowIndex = (r: Row) => rows.indexOf(r);
  const optionId = (i: number) => `${listId}-row-${i}`;

  const renderOption = (r: Row) => {
    if (r.kind !== 'option') return null;
    const o = r.option;
    const i = rowIndex(r);
    const isSel = o.value === value;
    if (confirming === o.value) {
      return (
        <li key={o.value} data-row={i} className="cat-confirm" role="presentation">
          <span className="min-w-0 flex-1 text-[13px] text-ink-700">
            Удалить <b className="text-ink-900 font-semibold">«{o.label}»</b>?
          </span>
          <button type="button" className="cat-mini cat-mini-danger" disabled={busy} onClick={() => void remove(o)}>
            {busy && <Spinner />}Удалить
          </button>
          <button type="button" className="cat-mini" disabled={busy} onClick={() => { setConfirming(null); searchRef.current?.focus(); }}>
            Отмена
          </button>
        </li>
      );
    }
    return (
      <li key={o.value} id={optionId(i)} data-row={i} role="option" aria-selected={isSel}
        className={`cat-option ${i === active ? 'is-active' : ''} ${isSel ? 'is-selected' : ''}`}
        onMouseMove={() => { if (i !== active) setActive(i); }}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => choose(o.value)}>
        <span className={`cat-dot ${dotClass(o)}`} aria-hidden />
        <span className="min-w-0 flex-1 truncate">{o.label}</span>
        {isSel && <i className="fas fa-check text-[12px] text-brand-400" aria-hidden />}
        {canManage && !o.builtIn && (
          <button type="button" className="cat-del" title="Удалить категорию" aria-label={`Удалить категорию «${o.label}»`}
            disabled={busy}
            onClick={(e) => { e.stopPropagation(); setError(null); setConfirming(o.value); }}>
            <i className="fas fa-trash-can" aria-hidden />
          </button>
        )}
      </li>
    );
  };

  return (
    <>
      <button ref={triggerRef} type="button" id={id} role="combobox"
        aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? listId : undefined}
        aria-required="true" aria-invalid={invalid} aria-describedby={describedBy}
        onClick={() => (open ? close() : openPanel())} onKeyDown={onTriggerKey}
        className={`cat-trigger ${open ? 'is-open' : ''} ${invalid ? 'is-invalid' : ''}`}>
        {selected
          ? <><span className={`cat-dot ${dotClass(selected)}`} aria-hidden /><span className="min-w-0 flex-1 truncate text-left">{selected.label}</span></>
          : <span className="min-w-0 flex-1 truncate text-left text-ink-400">Выберите категорию</span>}
        <i className="fas fa-chevron-down cat-chevron" aria-hidden />
      </button>

      {open && createPortal(
        // Панель выносится в body: окно формы прокручивается и анимируется, внутри него fixed считается от окна.
        <div ref={panelRef} className="admin-modal cat-panel" onKeyDown={onPanelKey}
          style={{ left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom }}>
          <div className="cat-search">
            <i className="fas fa-magnifying-glass text-[12px] text-ink-400" aria-hidden />
            <input ref={searchRef} type="text" className="cat-q" value={query} maxLength={MAX_NAME}
              onChange={(e) => { setQuery(e.target.value); setActive(0); setError(null); }}
              placeholder={canManage ? 'Найти или добавить категорию' : 'Найти категорию'}
              aria-label="Поиск категории" aria-controls={listId} aria-autocomplete="list"
              aria-activedescendant={rows[active] && !confirming ? optionId(active) : undefined} />
            {query && (
              <button type="button" className="cat-clear" aria-label="Очистить поиск" onClick={() => { setQuery(''); searchRef.current?.focus(); }}>
                <i className="fas fa-xmark" aria-hidden />
              </button>
            )}
          </div>

          {error && <p className="cat-error" role="alert"><i className="fas fa-circle-exclamation mt-0.5" aria-hidden />{error}</p>}

          <ul ref={listRef} id={listId} role="listbox" aria-label="Категории" className="cat-list scroll-soft">
            {builtIn.length > 0 && <li role="presentation" className="cat-group">Основные</li>}
            {builtIn.map(renderOption)}
            {custom.length > 0 && <li role="presentation" className="cat-group">Добавленные</li>}
            {custom.map(renderOption)}
            {createRow && createRow.kind === 'create' && (
              <li id={optionId(rowIndex(createRow))} data-row={rowIndex(createRow)} role="option" aria-selected={false}
                className={`cat-option cat-create ${rowIndex(createRow) === active ? 'is-active' : ''}`}
                onMouseMove={() => setActive(rowIndex(createRow))}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => { if (!busy) void create(createRow.name); }}>
                {busy ? <Spinner /> : <i className="fas fa-plus text-[12px]" aria-hidden />}
                <span className="min-w-0 flex-1 truncate">Добавить «{createRow.name}»</span>
                <kbd className="cat-kbd">Enter</kbd>
              </li>
            )}
            {rows.length === 0 && (
              <li role="presentation" className="cat-empty">
                {canManage && q.length > 0 && q.length < MIN_NAME ? `Название — не короче ${MIN_NAME} символов` : 'Ничего не найдено'}
              </li>
            )}
          </ul>

          {canManage && (
            <p className="cat-foot">
              {custom.length > 0 || options.some(o => !o.builtIn)
                ? 'Добавленные категории можно удалить, если они не указаны у мероприятий.'
                : 'Чтобы добавить категорию, введите её название в поиске.'}
            </p>
          )}
        </div>,
        document.body,
      )}
    </>
  );
}
