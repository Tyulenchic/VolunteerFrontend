import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { StatusBadge, STATUS_TONE } from '../../components/ui/StatusBadge';
import { coordinationApi } from '../../api/coordination';
import { useDebounced } from '../../hooks/useListHelpers';
import type { CoordinationEvent } from '../../types/coordination';
import { siteDayDiff, siteParts } from '../../utils/siteTime';

export type EventGroupKey = 'now' | 'upcoming' | 'drafts' | 'past' | 'cancelled';

const GROUP_TITLE: Record<EventGroupKey, string> = {
  now: 'Идут сейчас', upcoming: 'Предстоящие', drafts: 'Черновики', past: 'Прошедшие', cancelled: 'Отменённые',
};
export const EVENT_STATUS_LABEL: Record<string, string> = {
  Draft: 'Черновик', Published: 'Опубликовано', Completed: 'Завершено', Cancelled: 'Отменено', Archived: 'В архиве',
};
const time = (iso: string) => { const t = Date.parse(iso); return Number.isNaN(t) ? 0 : t; };

/** В какую группу попадает мероприятие: опубликованные делятся по времени, остальные — по статусу. */
export function eventGroupOf(e: CoordinationEvent, now: number = Date.now()): EventGroupKey {
  switch (e.status) {
    case 'Draft': return 'drafts';
    case 'Cancelled': return 'cancelled';
    case 'Published':
      if (time(e.endsAt) < now) return 'past';
      return time(e.startsAt) <= now ? 'now' : 'upcoming';
    default: return 'past';
  }
}

/** «сегодня, 10:00», «завтра, 11:00», «20 декабря, 11:00», для другого года — с годом. */
export function formatWhen(iso: string, now: number = Date.now()): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  const d = new Date(t);
  const hm = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  const days = siteDayDiff(t, now);
  if (days === 0) return `сегодня, ${hm}`;
  if (days === 1) return `завтра, ${hm}`;
  if (days === -1) return `вчера, ${hm}`;
  const sameYear = siteParts(d).y === siteParts(now).y;
  const date = d.toLocaleDateString('ru-RU', sameYear ? { day: 'numeric', month: 'long' } : { day: 'numeric', month: 'long', year: 'numeric' });
  return `${date.replace(/\s*г\.$/, '')}, ${hm}`;
}

function EventStatus({ event, group }: { event: CoordinationEvent; group: EventGroupKey }) {
  if (group === 'now') return <StatusBadge tone="success">Идёт</StatusBadge>;
  return <StatusBadge tone={STATUS_TONE[event.status] ?? 'neutral'}>{EVENT_STATUS_LABEL[event.status] ?? event.status}</StatusBadge>;
}


/** Сколько мероприятий приходит за один раз; следующие подгружаются при прокрутке списка. */
export const PICKER_PAGE = 30;

/** Что показать на кнопке выбора: хватает основных полей мероприятия. */
export type PickedEvent = Pick<CoordinationEvent, 'id' | 'title' | 'status' | 'startsAt' | 'endsAt' | 'organizationName'>;

type Loader = (params: { search?: string; skip: number; take: number }) => Promise<{ items: CoordinationEvent[]; totalCount: number }>;

const PANEL_SPACE = 420;

interface EventPickerProps {
  /** Выбранное мероприятие (его может не быть среди загруженных — тогда оно всё равно видно на кнопке). */
  selected: PickedEvent | null;
  onChange: (id: string) => void;
  /** Подпись поля — для поиска и для чтения с экрана. */
  label?: string;
  /** Откуда брать мероприятия; по умолчанию — сервер «Задач и команд». */
  load?: Loader;
}

/**
 * Выбор мероприятия на странице «Задачи и команды»: панель с поиском на сервере, по 30 мероприятий
 * с подгрузкой при прокрутке, группы (идут сейчас, предстоящие, черновики, прошедшие, отменённые) и бейджи статусов.
 */
export function EventPicker({ selected, onChange, label = 'Мероприятие', load = coordinationApi.events as Loader }: EventPickerProps) {
  const listId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const request = useRef(0);
  const selectedId = selected?.id ?? null;

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const search = useDebounced(query.trim(), 300);
  const [items, setItems] = useState<CoordinationEvent[]>([]);
  // По какому запросу получен список на экране: пока он отстаёт от набранного, Enter ничего не выбирает.
  const [itemsSearch, setItemsSearch] = useState('');
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [active, setActive] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [pos, setPos] = useState<{ left: number; width: number; top?: number; bottom?: number }>({ left: 0, width: 0 });

  const fetchPage = useCallback((skip: number) => {
    const id = ++request.current;
    setLoading(true);
    setFailed(false);
    load({ search: search || undefined, skip, take: PICKER_PAGE })
      .then(page => {
        if (id !== request.current) return;
        setItems(prev => (skip === 0 ? page.items : [...prev, ...page.items.filter(e => !prev.some(p => p.id === e.id))]));
        // При открытии подсвечено выбранное мероприятие, если оно на первой странице.
        if (skip === 0) setActive(Math.max(page.items.findIndex(e => e.id === selectedId), 0));
        setItemsSearch(search);
        setTotal(page.totalCount);
      })
      .catch(() => { if (id === request.current) setFailed(true); })
      .finally(() => { if (id === request.current) setLoading(false); });
  }, [load, search, selectedId]);

  // Открыли панель или поменяли поиск — список заново с первой страницы.
  useEffect(() => { if (open) fetchPage(0); }, [open, fetchPage]);

  const more = items.length < total;
  const loadMore = useCallback(() => { if (more && !loading && !failed) fetchPage(items.length); }, [more, loading, failed, fetchPage, items.length]);

  const onListScroll = () => {
    const el = listRef.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 80) loadMore();
  };
  // Если первая страница целиком поместилась без прокрутки, а на сервере есть ещё — догружаем сами.
  useEffect(() => {
    const el = listRef.current;
    if (open && el && el.scrollHeight <= el.clientHeight) loadMore();
  }, [open, items, loadMore]);

  const selectedGroup = selected ? eventGroupOf(selected as CoordinationEvent, now) : null;
  const rows = useMemo(() => items.map(event => ({ event, group: eventGroupOf(event, now) })), [items, now]);
  const current = Math.min(active, Math.max(rows.length - 1, 0));

  const place = useCallback(() => {
    const t = triggerRef.current;
    if (!t) return;
    const r = t.getBoundingClientRect();
    const width = Math.min(Math.max(r.width, 460), window.innerWidth - 16);
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
    const below = window.innerHeight - r.bottom;
    setPos(below < PANEL_SPACE && r.top > below
      ? { left, width, bottom: window.innerHeight - r.top + 6 }
      : { left, width, top: r.bottom + 6 });
  }, []);

  const close = useCallback((focusTrigger = true) => {
    setOpen(false);
    setQuery('');
    if (focusTrigger) triggerRef.current?.focus({ preventScroll: true });
  }, []);

  const openPanel = () => {
    place();
    setNow(Date.now());
    setOpen(true);
  };

  useLayoutEffect(() => { if (open) searchRef.current?.focus({ preventScroll: true }); }, [open]);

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
    listRef.current?.querySelector<HTMLElement>(`[data-row="${current}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [current, open]);

  const choose = (id: string) => { if (id !== selected?.id) onChange(id); close(); };

  const onPanelKey = (e: ReactKeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (e.key === 'Tab') { e.preventDefault(); close(); return; }
    if (e.target !== searchRef.current) return;
    const n = Math.max(rows.length, 1);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (current >= rows.length - 2) loadMore();
      setActive((current + 1) % n);
    }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((current - 1 + n) % n); }
    else if (e.key === 'Home') { e.preventDefault(); setActive(0); }
    else if (e.key === 'End') { e.preventDefault(); setActive(rows.length - 1); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      const r = rows[current];
      if (r && query.trim() === itemsSearch) choose(r.event.id);
    }
  };

  const onTriggerKey = (e: ReactKeyboardEvent) => {
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); openPanel(); }
  };

  const optionId = (i: number) => `${listId}-row-${i}`;
  const searching = query.trim() !== search;

  return (
    <>
      <button ref={triggerRef} type="button" role="combobox" aria-label={label}
        aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? listId : undefined}
        onClick={() => (open ? close() : openPanel())} onKeyDown={onTriggerKey}
        className={`cat-trigger evp-trigger ${open ? 'is-open' : ''}`}>
        <i className="fas fa-calendar-days evp-trigger-icon" aria-hidden />
        {selected ? (
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold text-ink-900">{selected.title}</span>
            <span className="evp-meta">
              <span className="truncate">{formatWhen(selected.startsAt, now)}{selected.organizationName && ` · ${selected.organizationName}`}</span>
              <EventStatus event={selected as CoordinationEvent} group={selectedGroup!} />
            </span>
          </span>
        ) : (
          <span className="min-w-0 flex-1 truncate text-ink-400">Выберите мероприятие</span>
        )}
        <i className="fas fa-chevron-down cat-chevron" aria-hidden />
      </button>

      {open && createPortal(
        <div ref={panelRef} className="admin-modal cat-panel evp-panel" onKeyDown={onPanelKey}
          style={{ left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom }}>
          <div className="cat-search">
            <i className="fas fa-magnifying-glass text-[12px] text-ink-400" aria-hidden />
            <input ref={searchRef} type="text" className="cat-q" value={query}
              onChange={(e) => { setQuery(e.target.value); setActive(0); }}
              placeholder="Название мероприятия или организации"
              aria-label="Поиск мероприятия" aria-controls={listId} aria-autocomplete="list"
              aria-activedescendant={rows[current] ? optionId(current) : undefined} />
            {query && (
              <button type="button" className="cat-clear" aria-label="Очистить поиск" onClick={() => { setQuery(''); searchRef.current?.focus(); }}>
                <i className="fas fa-xmark" aria-hidden />
              </button>
            )}
          </div>

          <ul ref={listRef} id={listId} role="listbox" aria-label="Мероприятия" aria-busy={loading}
            className="cat-list evp-list scroll-soft" onScroll={onListScroll}>
            {rows.map((r, i) => {
              const header = i === 0 || rows[i - 1].group !== r.group
                ? <li key={`h-${r.group}-${i}`} role="presentation" className="cat-group">{GROUP_TITLE[r.group]}</li>
                : null;
              const e = r.event;
              const isSel = e.id === selected?.id;
              return [
                header,
                <li key={e.id} id={optionId(i)} data-row={i} role="option" aria-selected={isSel}
                  className={`cat-option evp-option ${i === current ? 'is-active' : ''} ${isSel ? 'is-selected' : ''}`}
                  onMouseMove={() => { if (i !== current) setActive(i); }}
                  onMouseDown={(ev) => ev.preventDefault()}
                  onClick={() => choose(e.id)}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{e.title}</span>
                    <span className="evp-sub">{formatWhen(e.startsAt, now)}{e.organizationName && ` · ${e.organizationName}`}</span>
                  </span>
                  <EventStatus event={e} group={r.group} />
                  <i className={`fas fa-check evp-check ${isSel ? '' : 'invisible'}`} aria-hidden />
                </li>,
              ];
            })}
            {loading && <li role="presentation" className="cat-empty"><i className="fas fa-spinner fa-spin mr-2" aria-hidden />Загрузка…</li>}
            {failed && !loading && (
              <li role="presentation" className="cat-empty">
                Не удалось загрузить. <button type="button" className="underline" onClick={() => fetchPage(items.length)}>Повторить</button>
              </li>
            )}
            {!loading && !failed && !searching && rows.length === 0 && <li role="presentation" className="cat-empty">{search ? 'Ничего не найдено' : 'Мероприятий нет'}</li>}
          </ul>

          <p className="cat-foot">
            {search ? `Найдено: ${total}` : `Всего мероприятий: ${total}`}{rows.length < total && ` · показано ${rows.length}`}
            <span className="evp-keys"><kbd className="cat-kbd">↑↓</kbd><kbd className="cat-kbd">Enter</kbd></span>
          </p>
        </div>,
        document.body,
      )}
    </>
  );
}
