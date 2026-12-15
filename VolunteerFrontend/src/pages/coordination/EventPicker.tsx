import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { StatusBadge, STATUS_TONE } from '../../components/ui/StatusBadge';
import type { CoordinationEvent } from '../../types/coordination';

export type EventGroupKey = 'now' | 'upcoming' | 'drafts' | 'past' | 'cancelled';
export interface EventGroup { key: EventGroupKey; title: string; events: CoordinationEvent[]; collapsible: boolean; }

const GROUP_TITLE: Record<EventGroupKey, string> = {
  now: 'Идут сейчас', upcoming: 'Предстоящие', drafts: 'Черновики', past: 'Прошедшие', cancelled: 'Отменённые',
};
/** Прошедшие и отменённые нужны редко — по умолчанию свёрнуты. */
const COLLAPSIBLE: EventGroupKey[] = ['past', 'cancelled'];
const ORDER: EventGroupKey[] = ['now', 'upcoming', 'drafts', 'past', 'cancelled'];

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

/** Группы в порядке показа; предстоящие и черновики — от ближайших, прошедшие и отменённые — от свежих. */
export function groupEvents(events: CoordinationEvent[], now: number = Date.now()): EventGroup[] {
  const buckets = new Map<EventGroupKey, CoordinationEvent[]>(ORDER.map(k => [k, []]));
  for (const e of events) buckets.get(eventGroupOf(e, now))!.push(e);
  return ORDER
    .map(key => {
      const list = buckets.get(key)!;
      const desc = key === 'past' || key === 'cancelled';
      list.sort((a, b) => (desc ? time(b.startsAt) - time(a.startsAt) : time(a.startsAt) - time(b.startsAt)));
      return { key, title: GROUP_TITLE[key], events: list, collapsible: COLLAPSIBLE.includes(key) };
    })
    .filter(g => g.events.length > 0);
}

const dayStart = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };

/** «сегодня, 10:00», «завтра, 11:00», «20 декабря, 11:00», для другого года — с годом. */
export function formatWhen(iso: string, now: number = Date.now()): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  const d = new Date(t);
  const hm = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  const days = Math.round((dayStart(t) - dayStart(now)) / 86_400_000);
  if (days === 0) return `сегодня, ${hm}`;
  if (days === 1) return `завтра, ${hm}`;
  if (days === -1) return `вчера, ${hm}`;
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  const date = d.toLocaleDateString('ru-RU', sameYear ? { day: 'numeric', month: 'long' } : { day: 'numeric', month: 'long', year: 'numeric' });
  return `${date.replace(/\s*г\.$/, '')}, ${hm}`;
}

const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();

function EventStatus({ event, group }: { event: CoordinationEvent; group: EventGroupKey }) {
  if (group === 'now') return <StatusBadge tone="success">Идёт</StatusBadge>;
  return <StatusBadge tone={STATUS_TONE[event.status] ?? 'neutral'}>{EVENT_STATUS_LABEL[event.status] ?? event.status}</StatusBadge>;
}

function Reviews({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span className="evp-reviews" title={`Отчётов на проверке: ${count}`}>
      <i className="fas fa-clipboard-check" aria-hidden />{count}
      <span className="sr-only"> на проверке</span>
    </span>
  );
}

type Row = { kind: 'event'; event: CoordinationEvent; group: EventGroupKey } | { kind: 'toggle'; group: EventGroup; open: boolean };

const PANEL_SPACE = 420;

interface EventPickerProps {
  events: CoordinationEvent[];
  value: string | null;
  onChange: (id: string) => void;
  /** Подпись поля — для поиска и для чтения с экрана. */
  label?: string;
}

/**
 * Выбор мероприятия на странице «Задачи и команды»: вместо длинного системного списка — панель с поиском,
 * группами (идут сейчас, предстоящие, черновики; прошедшие и отменённые свёрнуты) и бейджами статусов.
 */
export function EventPicker({ events, value, onChange, label = 'Мероприятие' }: EventPickerProps) {
  const listId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeRaw, setActive] = useState(0);
  const [expanded, setExpanded] = useState<Set<EventGroupKey>>(new Set());
  const [now, setNow] = useState(() => Date.now());
  const [pos, setPos] = useState<{ left: number; width: number; top?: number; bottom?: number }>({ left: 0, width: 0 });

  const selected = events.find(e => e.id === value) ?? null;
  const selectedGroup = selected ? eventGroupOf(selected, now) : null;
  const groups = useMemo(() => groupEvents(events, now), [events, now]);

  const q = norm(query);
  const rows: Row[] = useMemo(() => {
    const r: Row[] = [];
    for (const g of groups) {
      const list = q
        ? g.events.filter(e => norm(`${e.title} ${e.organizationName ?? ''} ${formatWhen(e.startsAt, now)}`).includes(q))
        : g.events;
      if (list.length === 0) continue;
      // При поиске показываем всё найденное, иначе свёрнутые группы раскрываются по клику.
      const isOpen = !g.collapsible || q !== '' || expanded.has(g.key);
      if (g.collapsible && !q) r.push({ kind: 'toggle', group: { ...g, events: list }, open: isOpen });
      if (isOpen) for (const event of list) r.push({ kind: 'event', event, group: g.key });
    }
    return r;
  }, [groups, q, expanded, now]);
  // -1 — «как при открытии»: выбранное мероприятие или первое в списке.
  const autoActive = Math.max(rows.findIndex(r => r.kind === 'event' && r.event.id === value), rows.findIndex(r => r.kind === 'event'), 0);
  const active = activeRaw < 0 ? autoActive : Math.min(activeRaw, Math.max(rows.length - 1, 0));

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
    // Выбранное в свёрнутой группе должно быть видно сразу.
    const exp = new Set<EventGroupKey>();
    if (selectedGroup && COLLAPSIBLE.includes(selectedGroup)) exp.add(selectedGroup);
    setExpanded(exp);
    setNow(Date.now());
    setActive(-1);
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
    listRef.current?.querySelector<HTMLElement>(`[data-row="${active}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [active, open]);

  const toggle = (key: EventGroupKey) => setExpanded(s => {
    const n = new Set(s);
    if (n.has(key)) n.delete(key); else n.add(key);
    return n;
  });

  const choose = (id: string) => { if (id !== value) onChange(id); close(); };

  const activate = (row: Row | undefined) => {
    if (!row) return;
    if (row.kind === 'event') choose(row.event.id);
    else toggle(row.group.key);
  };

  const onPanelKey = (e: ReactKeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (e.key === 'Tab') { e.preventDefault(); close(); return; }
    if (e.target !== searchRef.current) return;
    const n = Math.max(rows.length, 1);
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => ((a < 0 ? active : a) + 1) % n); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => ((a < 0 ? active : a) - 1 + n) % n); }
    else if (e.key === 'Home') { e.preventDefault(); setActive(0); }
    else if (e.key === 'End') { e.preventDefault(); setActive(rows.length - 1); }
    else if (e.key === 'Enter') { e.preventDefault(); activate(rows[active]); }
  };

  const onTriggerKey = (e: ReactKeyboardEvent) => {
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); openPanel(); }
  };

  const optionId = (i: number) => `${listId}-row-${i}`;
  const total = groups.reduce((s, g) => s + g.events.length, 0);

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
              <EventStatus event={selected} group={selectedGroup!} />
              <Reviews count={selected.pendingReviews} />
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
              placeholder="Название, организация или дата"
              aria-label="Поиск мероприятия" aria-controls={listId} aria-autocomplete="list"
              aria-activedescendant={rows[active] ? optionId(active) : undefined} />
            {query && (
              <button type="button" className="cat-clear" aria-label="Очистить поиск" onClick={() => { setQuery(''); searchRef.current?.focus(); }}>
                <i className="fas fa-xmark" aria-hidden />
              </button>
            )}
          </div>

          <ul ref={listRef} id={listId} role="listbox" aria-label="Мероприятия" className="cat-list evp-list scroll-soft">
            {rows.map((r, i) => {
              const prev = rows[i - 1];
              if (r.kind === 'toggle') {
                return (
                  <li key={`t-${r.group.key}`} id={optionId(i)} data-row={i} role="option" aria-selected={false} aria-expanded={r.open}
                    className={`evp-toggle ${i === active ? 'is-active' : ''}`}
                    onMouseMove={() => { if (i !== active) setActive(i); }}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => toggle(r.group.key)}>
                    <i className={`fas fa-chevron-right evp-toggle-chev ${r.open ? 'is-open' : ''}`} aria-hidden />
                    <span className="flex-1">{r.group.title}</span>
                    <span className="evp-count">{r.group.events.length}</span>
                  </li>
                );
              }
              // Заголовок группы — перед её первой строкой, если группу не открывает строка-переключатель.
              const firstInGroup = !prev || prev.kind !== 'event' || prev.group !== r.group;
              const afterToggle = prev?.kind === 'toggle' && prev.group.key === r.group;
              const header = firstInGroup && !afterToggle
                ? <li key={`h-${r.group}`} role="presentation" className="cat-group">{GROUP_TITLE[r.group]}</li>
                : null;
              const e = r.event;
              const isSel = e.id === value;
              return [
                header,
                <li key={e.id} id={optionId(i)} data-row={i} role="option" aria-selected={isSel}
                  className={`cat-option evp-option ${i === active ? 'is-active' : ''} ${isSel ? 'is-selected' : ''}`}
                  onMouseMove={() => { if (i !== active) setActive(i); }}
                  onMouseDown={(ev) => ev.preventDefault()}
                  onClick={() => choose(e.id)}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{e.title}</span>
                    <span className="evp-sub">{formatWhen(e.startsAt, now)}{e.organizationName && ` · ${e.organizationName}`}</span>
                  </span>
                  <Reviews count={e.pendingReviews} />
                  <EventStatus event={e} group={r.group} />
                  <i className={`fas fa-check evp-check ${isSel ? '' : 'invisible'}`} aria-hidden />
                </li>,
              ];
            })}
            {rows.length === 0 && <li role="presentation" className="cat-empty">Ничего не найдено</li>}
          </ul>

          <p className="cat-foot">
            {q ? `Найдено: ${rows.filter(r => r.kind === 'event').length} из ${total}` : `Всего мероприятий: ${total}`}
            <span className="evp-keys"><kbd className="cat-kbd">↑↓</kbd><kbd className="cat-kbd">Enter</kbd></span>
          </p>
        </div>,
        document.body,
      )}
    </>
  );
}
