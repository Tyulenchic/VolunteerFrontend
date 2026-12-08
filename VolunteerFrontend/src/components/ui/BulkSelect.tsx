import { useEffect, useRef, type ReactNode } from 'react';
import type { Selection } from '../../hooks/useSelection';
import { PAGE_SIZES, type PageSize, type AdminList } from '../../hooks/useAdminList';
import { ActionMenu, type MenuAction } from './ActionMenu';
import { Button } from './Button';
import { Pagination } from './Pagination';
import { Segmented } from './Segmented';

/** «1 запись», «3 записи», «7 записей». */
export function plural(n: number, [one, few, many]: [string, string, string]) {
  const m10 = n % 10, m100 = n % 100;
  return m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many;
}

/** Галочка выбора записи; `mixed` — часть страницы выбрана. */
export function SelectBox({ checked, mixed = false, onChange, label, className = '' }: {
  checked: boolean; mixed?: boolean; onChange: () => void; label: string; className?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (ref.current) ref.current.indeterminate = mixed; }, [mixed]);
  return (
    <input ref={ref} type="checkbox" checked={checked} onChange={onChange} aria-label={label} title={label}
      onClick={e => e.stopPropagation()}
      className={`select-box ${className}`} />
  );
}

/** Классы выбранной строки: заметная подсветка и синяя полоса слева, как у выделенных сообщений. */
export const selectedRowCls = (on: boolean) => (on ? 'is-selected' : '');

export interface BulkAction {
  key: string;
  label: string;
  icon?: string;
  danger?: boolean;
  /** 'status' — в меню «Изменить статус», иначе отдельной кнопкой. */
  group?: 'status';
  hidden?: boolean;
  onRun: () => void;
}

export function PageSizeSwitch({ value, onChange }: { value: PageSize; onChange: (v: PageSize) => void }) {
  return (
    <Segmented<string> label="Показывать по" value={String(value)} onChange={v => onChange(v === 'all' ? 'all' : (Number(v) as PageSize))}
      options={PAGE_SIZES.map(s => ({ value: String(s), label: s === 'all' ? 'Все' : String(s) }))} />
  );
}

const NOUN: [string, string, string] = ['запись', 'записи', 'записей'];

/**
 * Шапка списка: галочка «вся страница», число записей и переключатель 50 / 100 / Все. Как только что-то выбрано,
 * она превращается в панель массовых действий: счётчик, «Выбрать все N», действия раздела и отмена (✕ или Esc).
 */
export function BulkBar({ selection, pageIds, list, actions, busy, extra }: {
  selection: Selection;
  pageIds: string[];
  list: Pick<AdminList<unknown>, 'total' | 'items' | 'pageSize' | 'setPageSize' | 'all'>;
  actions: BulkAction[];
  /** Текст хода выполнения, пока действие идёт. */
  busy?: string | null;
  /** Что-то справа от счётчика в обычном режиме (необязательно). */
  extra?: ReactNode;
}) {
  const { count, active, allMatching } = selection;
  const page = selection.pageState(pageIds);
  const total = list.total;

  // Esc снимает выделение (если не открыт диалог или меню — у них своё Esc).
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('[role=dialog], [role=menu]')) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') && (t as HTMLInputElement).type !== 'checkbox') return;
      selection.clear();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [active, selection]);

  const visible = actions.filter(a => !a.hidden);
  const status = visible.filter(a => a.group === 'status');
  const buttons = visible.filter(a => a.group !== 'status');
  const menu: MenuAction[] = status.map(a => ({ label: a.label, icon: a.icon, danger: a.danger, onSelect: a.onRun }));
  const canSelectAll = !allMatching && total > count && page === 'all';

  return (
    <div role="toolbar" aria-label={active ? 'Действия с выбранными' : 'Список'}
      className={`bulk-bar sticky top-0 z-20 flex flex-wrap items-center gap-x-3 gap-y-2 px-4 min-h-[3.25rem] py-2 border-b transition-colors duration-150 ${active ? 'is-active' : ''}`}>
      <SelectBox checked={page === 'all'} mixed={page === 'some'} onChange={() => selection.togglePage(pageIds)}
        label={page === 'all' ? 'Снять выбор со страницы' : 'Выбрать все на странице'} />

      {active ? (
        <>
          <span className="bulk-count tabular-nums" aria-live="polite">
            {allMatching ? `Выбраны все: ${count}` : `${count} выбрано`}
          </span>
          {canSelectAll && (
            <button type="button" onClick={selection.selectAllMatching} className="text-[13px] font-medium text-brand-700 hover:underline">
              Выбрать все {total}
            </button>
          )}
          {allMatching && total > list.items.length && <span className="meta hidden sm:inline">включая не загруженные</span>}
          <div className="flex flex-wrap items-center gap-1.5 ml-auto">
            {busy && <span className="meta mr-1" aria-live="polite"><span className="spinner !w-3 !h-3 mr-1.5 align-[-2px]" aria-hidden />{busy}</span>}
            {menu.length > 0 && (
              <ActionMenu actions={menu} label="Изменить статус" triggerClassName="btn btn-secondary btn-sm"
                trigger={<><i className="fas fa-arrows-rotate text-[11px]" aria-hidden />Статус<i className="fas fa-chevron-down text-[9px] opacity-70" aria-hidden /></>} />
            )}
            {buttons.map(a => (
              <Button key={a.key} size="sm" variant={a.danger ? 'danger' : 'secondary'} disabled={!!busy} onClick={a.onRun}>
                {a.icon && <i className={`fas ${a.icon} text-[11px]`} aria-hidden />}{a.label}
              </Button>
            ))}
            <button type="button" onClick={selection.clear} aria-label="Отменить выделение" title="Отменить выделение (Esc)"
              className="ml-1 inline-flex items-center gap-1.5 h-8 px-2.5 rounded-control text-[13px] font-semibold text-ink-700 hover:text-ink-900 hover:bg-white/5">
              <i className="fas fa-xmark" aria-hidden />Отменить
            </button>
          </div>
        </>
      ) : (
        <>
          <span className="text-[13px] text-ink-500 tabular-nums">{total} {plural(total, NOUN)}</span>
          {extra}
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden sm:inline text-[12px] text-ink-400">Записей на странице</span>
            <PageSizeSwitch value={list.pageSize} onChange={list.setPageSize} />
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Низ списка: обычные страницы (50 / 100) или, в режиме «Все», подгрузка следующих порций при прокрутке до конца.
 */
export function ListFooter({ list }: { list: Pick<AdminList<unknown>, 'all' | 'skip' | 'take' | 'total' | 'setSkip' | 'items' | 'hasMore' | 'loadMore' | 'loadingMore' | 'capped'> }) {
  const sentinel = useRef<HTMLDivElement>(null);
  const { all, hasMore, loadMore } = list;
  useEffect(() => {
    if (!all || !hasMore || !sentinel.current || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) void loadMore(); }, { rootMargin: '600px 0px' });
    io.observe(sentinel.current);
    return () => io.disconnect();
  }, [all, hasMore, loadMore]);

  if (!all) return <Pagination skip={list.skip} take={list.take} total={list.total} onChange={list.setSkip} />;
  if (list.total === 0) return null;
  return (
    <div ref={sentinel} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-line text-[13px] text-ink-500">
      <span className="tabular-nums">Показано {list.items.length} из {list.total}</span>
      {list.capped ? (
        <span>Показаны первые {list.items.length}. Уточните поиск или фильтр, чтобы увидеть остальные.</span>
      ) : hasMore ? (
        <Button size="sm" variant="secondary" loading={list.loadingMore} onClick={() => void loadMore()}>Загрузить ещё</Button>
      ) : null}
    </div>
  );
}

/** Распорка виртуализированного списка: держит высоту не нарисованных строк. */
export function Spacer({ height, as = 'li', colSpan }: { height: number; as?: 'li' | 'tr' | 'div'; colSpan?: number }) {
  if (height <= 0) return null;
  if (as === 'tr') return <tr aria-hidden data-spacer="1"><td colSpan={colSpan} style={{ height, padding: 0, border: 0 }} /></tr>;
  if (as === 'div') return <div aria-hidden data-spacer="1" style={{ height }} />;
  return <li aria-hidden data-spacer="1" style={{ height, border: 0 }} />;
}
