import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { adminApi } from '../../api/admin';
import { useNotification } from '../../context/NotificationContext';
import { adminErrorMessage } from '../../utils/adminErrors';
import { hasEnded } from '../../utils/eventTime';
import { ActionMenu, type MenuAction } from '../../components/ui/ActionMenu';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { useConfirm } from '../../components/ui/ConfirmDialog';
import { Occupancy, capacityFromFreeSlots } from '../../components/ui/Occupancy';
import { PageHeader } from '../../components/ui/PageHeader';
import { SearchInput } from '../../components/ui/Input';
import { BulkBar, ListFooter, SelectBox, Spacer, allows, selectedOf, selectedRowCls, type BulkAction } from '../../components/ui/BulkSelect';
import { EmptyState, ErrorState } from '../../components/ui/PageStates';
import { useDebounced } from '../../hooks/useListHelpers';
import { useAdminList } from '../../hooks/useAdminList';
import { useSelection } from '../../hooks/useSelection';
import { useBulkAction } from '../../hooks/useBulkAction';
import { useWindowedRows } from '../../hooks/useWindowedRows';
import { Segmented } from '../../components/ui/Segmented';
import { CardGridSkeleton, ListSkeleton } from '../../components/ui/Skeleton';
import { STATUS_TONE, StatusBadge } from '../../components/ui/StatusBadge';
import { EventFormModal } from './EventFormModal';
import { EventStatisticsModal } from '../../components/admin/EventStatisticsModal';
import type { AdminEventListDto } from '../../types/admin';

type View = 'grid' | 'list';
const VIEW_KEY = 'admin.events.view';

const STATUS_LABEL: Record<string, string> = { Draft: 'Черновик', Published: 'Опубликовано', Cancelled: 'Отменено', Completed: 'Завершено', Archived: 'В архиве' };
const STATUS_FILTERS = [
  { value: '', label: 'Все' },
  { value: 'Draft', label: 'Черновики' },
  { value: 'Published', label: 'Опубликованы' },
  { value: 'Completed', label: 'Завершены' },
  { value: 'Cancelled', label: 'Отменены' },
  { value: 'Archived', label: 'Архив' },
];

const readView = (): View => { try { return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'grid'; } catch { return 'grid'; } };

export function AdminEventsPage() {
  const { notify } = useNotification();
  const confirm = useConfirm();
  const [params, setParams] = useSearchParams();

  const [searchInput, setSearchInput] = useState('');
  const search = useDebounced(searchInput);
  const status = params.get('status') ?? '';
  const filterKey = `${search}|${status}`;
  const list = useAdminList<AdminEventListDto>({
    listKey: 'events', filterKey, getId: e => e.id,
    fetchPage: (skip, take) => adminApi.getEvents(skip, take, search || undefined, status || undefined).then(r => ({ items: r.Items || [], total: r.Total || 0 })),
  });
  const { items: events, loading, failed, reload: load } = list;
  const selection = useSelection(filterKey, list.total);
  const bulk = useBulkAction('events', selection, list);
  const [windowRef, windowed] = useWindowedRows<HTMLUListElement>(events.length, { enabled: list.all, estimate: 92 });
  const [view, setView] = useState<View>(readView);
  const [selectedEvent, setSelectedEvent] = useState<AdminEventListDto | null>(null);
  const [statsFor, setStatsFor] = useState<AdminEventListDto | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const setStatus = (s: string) => { setParams(s ? { status: s } : {}, { replace: true }); };
  const changeView = (v: View) => { setView(v); try { localStorage.setItem(VIEW_KEY, v); } catch { /* not remembered */ } };

  const edit = (ev: AdminEventListDto) => { setSelectedEvent(ev); setIsFormOpen(true); };

  const setLocalStatus = (id: string, st: AdminEventListDto['status']) =>
    list.setItems(rows => rows.map(e => (e.id === id ? { ...e, status: st } : e)));

  // Одно действие за раз: повторное нажатие, пока запрос идёт, ничего не отправляет.
  const guarded = async (ev: AdminEventListDto, action: () => Promise<void>) => {
    if (busyId) return;
    setBusyId(ev.id);
    try { await action(); } finally { setBusyId(null); }
  };

  const publish = async (ev: AdminEventListDto) => {
    if (busyId || !(await confirm({ title: 'Опубликовать мероприятие?', message: `«${ev.title}» станет видно всем, волонтёры смогут подавать заявки.`, confirmLabel: 'Опубликовать', danger: false }))) return;
    await guarded(ev, async () => {
      try { await adminApi.publishEvent(ev.id); setLocalStatus(ev.id, 'Published'); notify('Мероприятие опубликовано'); }
      catch (e) { console.error(e); notify(adminErrorMessage(e, 'Не удалось опубликовать мероприятие'), 'error'); }
    });
  };
  const complete = async (ev: AdminEventListDto) => {
    if (busyId || !(await confirm({ title: 'Завершить мероприятие?', message: `«${ev.title}» будет отмечено как прошедшее: заявки закроются. Вернуть его в опубликованные нельзя.`, confirmLabel: 'Завершить' }))) return;
    await guarded(ev, async () => {
      try { await adminApi.completeEvent(ev.id); setLocalStatus(ev.id, 'Completed'); notify('Мероприятие завершено'); }
      catch (e) { console.error(e); notify(adminErrorMessage(e, 'Не удалось завершить мероприятие'), 'error'); }
    });
  };
  const cancel = async (ev: AdminEventListDto) => {
    if (busyId || !(await confirm({ title: 'Отменить мероприятие?', message: `«${ev.title}» будет отменено. Участники увидят новый статус.`, confirmLabel: 'Отменить мероприятие' }))) return;
    await guarded(ev, async () => {
      try { await adminApi.cancelEvent(ev.id, 'Отменено администратором'); setLocalStatus(ev.id, 'Cancelled'); notify('Мероприятие отменено'); }
      catch (e) { console.error(e); notify(adminErrorMessage(e, 'Не удалось отменить мероприятие'), 'error'); }
    });
  };
  const archive = async (ev: AdminEventListDto) => {
    if (busyId || !(await confirm({ title: 'Отправить в архив?', message: `«${ev.title}» исчезнет из публичного показа. Запись сохранится и останется видна здесь.`, confirmLabel: 'В архив' }))) return;
    await guarded(ev, async () => {
      try { await adminApi.archiveEvent(ev.id); setLocalStatus(ev.id, 'Archived'); notify('Мероприятие отправлено в архив'); }
      catch (e) { console.error(e); notify(adminErrorMessage(e, 'Не удалось отправить в архив'), 'error'); }
    });
  };
  const remove = async (ev: AdminEventListDto) => {
    if (busyId || !(await confirm({ title: 'Удалить мероприятие?', message: `«${ev.title}» будет удалено без возможности восстановления${ev.status === 'Completed' || ev.status === 'Archived' ? ', вместе с историей участия' : ''}.`, confirmLabel: 'Удалить' }))) return;
    await guarded(ev, async () => {
      try { await adminApi.deleteEvent(ev.id); notify('Мероприятие удалено'); load(); }
      catch (e) { console.error(e); notify(adminErrorMessage(e, 'Не удалось удалить мероприятие'), 'error'); }
    });
  };

  const menuFor = (ev: AdminEventListDto): MenuAction[] => [
    { label: 'Редактировать', icon: 'fa-pen', onSelect: () => edit(ev) },
    { label: 'Статистика', icon: 'fa-chart-simple', onSelect: () => setStatsFor(ev) },
    { label: 'Опубликовать', icon: 'fa-upload', onSelect: () => publish(ev), hidden: ev.status !== 'Draft' },
    { label: 'Завершить', icon: 'fa-flag-checkered', onSelect: () => complete(ev), hidden: ev.status !== 'Published' || !hasEnded(ev.endsAt) },
    { label: 'В архив', icon: 'fa-box-archive', onSelect: () => archive(ev), hidden: ev.status !== 'Completed' },
    // Rules: only a published event can be cancelled; any event except a published one can be deleted by hand.
    { label: 'Отменить', icon: 'fa-ban', onSelect: () => cancel(ev), hidden: ev.status !== 'Published', danger: true },
    { label: 'Удалить', icon: 'fa-trash', onSelect: () => remove(ev), hidden: ev.status === 'Published', danger: true },
  ];

  const quickAction = (ev: AdminEventListDto) =>
    ev.status === 'Draft' ? <Button size="sm" loading={busyId === ev.id} onClick={() => publish(ev)}><i className="fas fa-upload" />Опубликовать</Button>
    : ev.status === 'Published' && hasEnded(ev.endsAt) ? <Button size="sm" variant="secondary" loading={busyId === ev.id} onClick={() => complete(ev)}><i className="fas fa-flag-checkered" />Завершить</Button>
    : null;

  const filtered = !!(searchInput || status);
  const empty = !loading && !failed && events.length === 0;
  const pageIds = events.map(e => e.id);

  // Массовые действия: видны только те, что подходят хотя бы одной выбранной записи. Сервер всё равно применяет
  // каждое по тем же правилам, что и одиночное, и пропускает неподходящие.
  const sel = selectedOf(selection, list, e => e.id);
  const bulkActions: BulkAction[] = [
    { key: 'publish', group: 'status', label: 'Опубликовать', icon: 'fa-upload', hidden: !allows(sel, e => e.status === 'Draft'), onRun: () => bulk.run({ action: 'publish', title: 'Опубликовать мероприятия?', message: 'Черновики станут видны всем; остальные будут пропущены.', confirmLabel: 'Опубликовать', doneLabel: 'Опубликовано' }) },
    { key: 'complete', group: 'status', label: 'Завершить', icon: 'fa-flag-checkered', hidden: !allows(sel, e => e.status === 'Published' && hasEnded(e.endsAt)), onRun: () => bulk.run({ action: 'complete', title: 'Завершить мероприятия?', message: 'Опубликованные и уже прошедшие будут отмечены завершёнными, заявки закроются.', confirmLabel: 'Завершить', doneLabel: 'Завершено' }) },
    { key: 'cancel', group: 'status', label: 'Отменить', icon: 'fa-ban', danger: true, hidden: !allows(sel, e => e.status === 'Published'), onRun: () => bulk.run({ action: 'cancel', title: 'Отменить мероприятия?', message: 'Опубликованные мероприятия будут отменены, участники увидят новый статус.', confirmLabel: 'Отменить мероприятия', danger: true, doneLabel: 'Отменено' }) },
    { key: 'archive', label: 'В архив', icon: 'fa-box-archive', hidden: !allows(sel, e => e.status === 'Completed'), onRun: () => bulk.run({ action: 'archive', title: 'Отправить в архив?', message: 'Завершённые мероприятия исчезнут из публичного показа, записи сохранятся.', confirmLabel: 'В архив', doneLabel: 'В архиве' }) },
    { key: 'delete', label: 'Удалить', icon: 'fa-trash', danger: true, hidden: !allows(sel, e => e.status !== 'Published'), onRun: () => bulk.run({ action: 'delete', title: 'Удалить мероприятия?', message: 'Записи будут удалены без возможности восстановления. Опубликованные удалить нельзя — они будут пропущены.', confirmLabel: 'Удалить', danger: true, doneLabel: 'Удалено' }) },
  ];
  const bar = <BulkBar selection={selection} pageIds={pageIds} list={list} actions={bulkActions} busy={bulk.busy} />;
  const itemProps = (ev: AdminEventListDto) => ({
    ev, menu: menuFor(ev), quick: quickAction(ev), onOpen: () => edit(ev),
    selecting: selection.isSelectionMode, selected: selection.isSelected(ev.id), onToggle: () => selection.toggle(ev.id), lazy: list.all,
  });

  return (
    <div className="space-y-5">
      <PageHeader title="Мероприятия" description="Создание, публикация и ведение мероприятий платформы."
        actions={<Button onClick={() => { setSelectedEvent(null); setIsFormOpen(true); }}><i className="fas fa-plus" />Создать мероприятие</Button>} />

      <div className="flex flex-wrap items-center gap-3">
        <Segmented label="Статус" options={STATUS_FILTERS} value={status} onChange={setStatus} />
        <SearchInput label="Поиск по названию" placeholder="Поиск по названию…" value={searchInput} onChange={setSearchInput} />
        <div className="ml-auto">
          <Segmented<View> label="Вид" value={view} onChange={changeView}
            options={[{ value: 'grid', label: 'Сетка', icon: 'fa-table-cells-large' }, { value: 'list', label: 'Список', icon: 'fa-list' }]} />
        </div>
      </div>

      {loading && events.length === 0 ? (
        view === 'grid' ? <CardGridSkeleton /> : <Card><ListSkeleton /></Card>
      ) : failed ? (
        <Card><ErrorState message="Не удалось загрузить мероприятия" onRetry={load} /></Card>
      ) : empty ? (
        <Card>
          <EmptyState
            icon="fa-calendar-days"
            title={filtered ? 'Мероприятия не найдены' : 'Мероприятий пока нет'}
            hint={filtered ? 'Измените поиск или сбросьте фильтр статуса.' : 'Создайте первое мероприятие — после публикации волонтёры смогут подать заявку.'}
            action={filtered
              ? <Button variant="secondary" size="sm" onClick={() => { setSearchInput(''); setStatus(''); }}>Сбросить фильтры</Button>
              : <Button size="sm" onClick={() => { setSelectedEvent(null); setIsFormOpen(true); }}><i className="fas fa-plus" />Создать мероприятие</Button>}
          />
        </Card>
      ) : view === 'grid' ? (
        <>
          <Card className="overflow-clip sticky top-0 z-20">{bar}</Card>
          <div className={`grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 transition-opacity ${loading ? 'opacity-60' : ''}`}>
            {events.map(ev => <EventCard key={ev.id} {...itemProps(ev)} />)}
          </div>
          <Card className="overflow-clip"><ListFooter list={list} /></Card>
        </>
      ) : (
        <Card className={`overflow-clip transition-opacity ${loading ? 'opacity-60' : ''}`}>
          {bar}
          <ul ref={windowRef} className="divide-y divide-line">
            <Spacer height={windowed.padTop} />
            {events.slice(windowed.start, windowed.end).map(ev => <EventRow key={ev.id} {...itemProps(ev)} />)}
            <Spacer height={windowed.padBottom} />
          </ul>
          <ListFooter list={list} />
        </Card>
      )}

      <EventFormModal
        isOpen={isFormOpen}
        onClose={() => { setIsFormOpen(false); setSelectedEvent(null); }}
        onSuccess={() => { load(); setSelectedEvent(null); }}
        event={selectedEvent}
      />
      {statsFor && <EventStatisticsModal eventId={statsFor.id} title={statsFor.title} onClose={() => setStatsFor(null)} />}
    </div>
  );
}

interface ItemProps {
  ev: AdminEventListDto; menu: MenuAction[]; quick: React.ReactNode; onOpen: () => void;
  /** Режим выбора: у записи видна галочка. */
  selecting: boolean; selected: boolean; onToggle: () => void;
  /** Длинный список («Все»): карточки за пределами экрана браузер не отрисовывает. */
  lazy?: boolean;
}

const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];

function DateBlock({ iso }: { iso: string }) {
  const d = new Date(iso);
  return (
    <div className="w-14 shrink-0 rounded-control bg-brand-50 text-brand-700 text-center py-2 leading-none">
      <div className="text-xl font-bold font-heading">{d.getDate()}</div>
      <div className="text-[10px] font-semibold uppercase tracking-wide mt-1">{MONTHS[d.getMonth()]}</div>
    </div>
  );
}

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });

function EventCard({ ev, menu, quick, onOpen, selecting, selected, onToggle, lazy }: ItemProps) {
  return (
    <article className={`flex flex-col rounded-card border border-line bg-surface shadow-card hover:border-line-strong transition-colors ${lazy ? 'cv-auto' : ''} ${selectedRowCls(selected)}`}>
      <div className="flex items-start gap-3 p-4">
        {selecting && <SelectBox checked={selected} onChange={onToggle} label={`Выбрать: ${ev.title}`} className="row-select mt-1" />}
        <DateBlock iso={ev.startsAt} />
        <div className="min-w-0 flex-1">
          <button type="button" onClick={onOpen} className="text-left" aria-label={`Редактировать: ${ev.title}`}>
            <h3 className="text-[15px] font-semibold text-ink-900 leading-snug line-clamp-2 hover:text-brand-700">{ev.title}</h3>
          </button>
          <p className="meta mt-1"><i className="far fa-clock mr-1.5" />{timeOf(ev.startsAt)}</p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <StatusBadge tone={STATUS_TONE[ev.status] ?? 'neutral'}>{STATUS_LABEL[ev.status] ?? ev.status}</StatusBadge>
          {ev.status === 'Draft' && ev.scheduledPublishAt && <StatusBadge tone="pending"><i className="far fa-clock mr-1" />Опубликуется {new Date(ev.scheduledPublishAt).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</StatusBadge>}
        </div>
      </div>
      <div className="flex-1 px-4 pb-4 space-y-2">
        <p className="meta truncate"><i className="fas fa-location-dot mr-1.5" />{ev.location}</p>
        <p className="meta truncate"><i className="far fa-user mr-1.5" />{ev.createdBy}</p>
        <Occupancy approved={ev.approvedParticipations} max={capacityFromFreeSlots(ev.approvedParticipations, ev.freeSlots)} />
      </div>
      <div className="flex items-center justify-end gap-1 px-4 py-2.5 border-t border-line min-h-[3.25rem]">
        {quick}<ActionMenu actions={menu} label={`Действия: ${ev.title}`} />
      </div>
    </article>
  );
}

function EventRow({ ev, menu, quick, onOpen, selecting, selected, onToggle }: ItemProps) {
  return (
    <li className={`flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3 hover:bg-surface-2 transition-colors ${selectedRowCls(selected)}`}>
      {selecting && <SelectBox checked={selected} onChange={onToggle} label={`Выбрать: ${ev.title}`} className="row-select" />}
      <DateBlock iso={ev.startsAt} />
      <div className="min-w-0 flex-1 basis-56">
        <div className="flex items-center gap-2 flex-wrap">
          <button type="button" onClick={onOpen} className="text-left" aria-label={`Редактировать: ${ev.title}`}>
            <h3 className="text-sm font-semibold text-ink-900 truncate hover:text-brand-700">{ev.title}</h3>
          </button>
          <StatusBadge tone={STATUS_TONE[ev.status] ?? 'neutral'}>{STATUS_LABEL[ev.status] ?? ev.status}</StatusBadge>
        {ev.status === 'Draft' && ev.scheduledPublishAt && <StatusBadge tone="pending"><i className="far fa-clock mr-1" />Опубликуется {new Date(ev.scheduledPublishAt).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</StatusBadge>}
        </div>
        <p className="meta mt-1"><i className="far fa-clock mr-1.5" />{timeOf(ev.startsAt)}<i className="fas fa-location-dot mx-1.5 ml-3" />{ev.location}</p>
        <p className="meta mt-0.5"><i className="far fa-user mr-1.5" />{ev.createdBy}</p>
      </div>
      <div className="w-44 hidden md:block"><Occupancy approved={ev.approvedParticipations} max={capacityFromFreeSlots(ev.approvedParticipations, ev.freeSlots)} /></div>
      <div className="flex items-center gap-1 ml-auto">{quick}<ActionMenu actions={menu} label={`Действия: ${ev.title}`} /></div>
    </li>
  );
}
