import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { adminApi } from '../../api/admin';
import { siteParts } from '../../utils/siteTime';
import { useNotification } from '../../context/NotificationContext';
import { adminErrorMessage } from '../../utils/adminErrors';
import { useAdminCounters } from '../../utils/adminCounters';
import { hasEnded } from '../../utils/eventTime';
import { ActionMenu, type MenuAction } from '../../components/ui/ActionMenu';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { useConfirm } from '../../components/ui/ConfirmDialog';
import { Occupancy, capacityFromFreeSlots } from '../../components/ui/Occupancy';
import { PageHeader } from '../../components/ui/PageHeader';
import { SearchInput } from '../../components/ui/Input';
import { BulkBar, ListFooter, SelectBox, Spacer, plural, selectedRowCls, type BulkAction } from '../../components/ui/BulkSelect';
import { EVENT_STATUSES, eligibleCount, eventAllows, type EventAction, type StatusCounts } from '../../utils/eventTransitions';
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
import { AdminCover } from '../../components/admin/AdminCover';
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

const STATUS_PLURAL: Record<string, string> = { Draft: 'Черновики', Published: 'Опубликованные', Completed: 'Завершённые', Cancelled: 'Отменённые', Archived: 'Архивные' };

/** Массовые действия над мероприятиями: подписи, подтверждение и последствия. Кому что подходит — по матрице статусов. */
const BULK: { action: EventAction; label: string; icon: string; group?: 'status'; danger?: boolean; verb: string; noun: [string, string, string]; title: string; confirmLabel: string; doneLabel: string; consequences: string }[] = [
  { action: 'publish', group: 'status', label: 'Опубликовать', icon: 'fa-upload', verb: 'опубликовать', noun: ['черновик', 'черновика', 'черновиков'], title: 'Опубликовать мероприятия?', confirmLabel: 'Опубликовать', doneLabel: 'Опубликовано', consequences: 'Они станут видны всем, волонтёры смогут подавать заявки. Уже закончившиеся опубликовать нельзя — они будут пропущены.' },
  { action: 'complete', group: 'status', label: 'Завершить', icon: 'fa-flag-checkered', verb: 'завершить', noun: ['опубликованное мероприятие', 'опубликованных мероприятия', 'опубликованных мероприятий'], title: 'Завершить мероприятия?', confirmLabel: 'Завершить', doneLabel: 'Завершено', consequences: 'Заявки закроются, вернуть в опубликованные будет нельзя. Завершить можно только прошедшие: ещё не закончившиеся будут пропущены.' },
  { action: 'cancel', group: 'status', label: 'Отменить', icon: 'fa-ban', danger: true, verb: 'отменить', noun: ['опубликованное мероприятие', 'опубликованных мероприятия', 'опубликованных мероприятий'], title: 'Отменить мероприятия?', confirmLabel: 'Отменить мероприятия', doneLabel: 'Отменено', consequences: 'Участники увидят новый статус и получат уведомления.' },
  { action: 'unpublish', group: 'status', label: 'Вернуть в черновики', icon: 'fa-file-pen', verb: 'вернуть в черновики', noun: ['опубликованное мероприятие', 'опубликованных мероприятия', 'опубликованных мероприятий'], title: 'Вернуть в черновики?', confirmLabel: 'Вернуть в черновики', doneLabel: 'Возвращено в черновики', consequences: 'Они скроются с сайта и перестанут принимать заявки. Поданные заявки, участники и фото сохранятся.' },
  { action: 'archive', label: 'В архив', icon: 'fa-box-archive', verb: 'отправить в архив', noun: ['завершённое или отменённое мероприятие', 'завершённых или отменённых мероприятия', 'завершённых или отменённых мероприятий'], title: 'Отправить в архив?', confirmLabel: 'В архив', doneLabel: 'В архиве', consequences: 'Они исчезнут из публичного показа. Ничего не удаляется: участники, фото и все данные сохранятся, восстановить можно здесь же.' },
  { action: 'restore', label: 'Восстановить', icon: 'fa-box-open', verb: 'восстановить', noun: ['мероприятие из архива', 'мероприятия из архива', 'мероприятий из архива'], title: 'Восстановить из архива?', confirmLabel: 'Восстановить', doneLabel: 'Восстановлено', consequences: 'Каждое вернётся в статус, который был до архива (завершено или отменено).' },
  { action: 'delete', label: 'Удалить', icon: 'fa-trash', danger: true, verb: 'удалить', noun: ['мероприятие', 'мероприятия', 'мероприятий'], title: 'Удалить мероприятия?', confirmLabel: 'Удалить', doneLabel: 'Удалено', consequences: 'Записи будут удалены без возможности восстановления, вместе с историей участия. Опубликованные удалить нельзя — их сначала отменяют или завершают.' },
];

const readView = (): View => { try { return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'grid'; } catch { return 'grid'; } };

export function AdminEventsPage() {
  // Те же числа, что у «Мероприятий» в меню: жёлтое — завершились, но ещё не в архиве (отметьте явку и отправьте в архив),
  // серое — черновики.
  const { events: eventCounts } = useAdminCounters();
  const statusFilters = STATUS_FILTERS.map(f =>
    f.value === 'Completed' ? { ...f, count: eventCounts?.completed, countTone: 'alert' as const, countLabel: `Завершились и ждут архива: ${eventCounts?.completed ?? 0}. Отметьте, кто пришёл, и отправьте в архив` }
    : f.value === 'Draft' ? { ...f, count: eventCounts?.drafts, countTone: 'muted' as const, countLabel: `Черновиков: ${eventCounts?.drafts ?? 0}` }
    : f);
  const { notify } = useNotification();
  const confirm = useConfirm();
  const [params, setParams] = useSearchParams();

  const [searchInput, setSearchInput] = useState('');
  const search = useDebounced(searchInput);
  const status = params.get('status') ?? '';
  const filterKey = `${search}|${status}`;
  // Сколько мероприятий каждого статуса во всём текущем фильтре (приходит со списком): состав «всех результатов».
  const [filterCounts, setFilterCounts] = useState<StatusCounts>({});
  const list = useAdminList<AdminEventListDto>({
    listKey: 'events', filterKey, getId: e => e.id,
    fetchPage: (skip, take) => adminApi.getEvents(skip, take, search || undefined, status || undefined).then(r => {
      setFilterCounts(r.StatusCounts ?? {});
      return { items: r.Items || [], total: r.Total || 0 };
    }),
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
  const unpublish = async (ev: AdminEventListDto) => {
    if (busyId || !(await confirm({ title: 'Вернуть в черновики?', message: `«${ev.title}» скроется с сайта и перестанет принимать заявки. Поданные заявки, участники и фото сохранятся; опубликовать снова можно в любой момент.`, confirmLabel: 'Вернуть в черновики', danger: false }))) return;
    await guarded(ev, async () => {
      try { await adminApi.unpublishEvent(ev.id); setLocalStatus(ev.id, 'Draft'); notify('Мероприятие возвращено в черновики'); }
      catch (e) { console.error(e); notify(adminErrorMessage(e, 'Не удалось вернуть в черновики'), 'error'); }
    });
  };
  const restore = async (ev: AdminEventListDto) => {
    if (busyId || !(await confirm({ title: 'Восстановить из архива?', message: `«${ev.title}» вернётся в статус, который был до архива (завершено или отменено), со всеми участниками и фото.`, confirmLabel: 'Восстановить', danger: false }))) return;
    await guarded(ev, async () => {
      try { await adminApi.restoreEvent(ev.id); notify('Мероприятие восстановлено из архива'); load(); }
      catch (e) { console.error(e); notify(adminErrorMessage(e, 'Не удалось восстановить мероприятие'), 'error'); }
    });
  };
  const archive = async (ev: AdminEventListDto) => {
    if (busyId || !(await confirm({ title: 'Отправить в архив?', message: `«${ev.title}» исчезнет из публичного показа. Ничего не удаляется: участники, фото и все данные сохранятся, восстановить можно здесь же.`, confirmLabel: 'В архив' }))) return;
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
    // Только переходы из матрицы статусов (utils/eventTransitions, та же на сервере).
    { label: 'Опубликовать', icon: 'fa-upload', onSelect: () => publish(ev), hidden: !eventAllows(ev.status, 'publish') },
    { label: 'Завершить', icon: 'fa-flag-checkered', onSelect: () => complete(ev), hidden: !eventAllows(ev.status, 'complete') || !hasEnded(ev.endsAt) },
    { label: 'Вернуть в черновики', icon: 'fa-file-pen', onSelect: () => unpublish(ev), hidden: !eventAllows(ev.status, 'unpublish') },
    { label: 'В архив', icon: 'fa-box-archive', onSelect: () => archive(ev), hidden: !eventAllows(ev.status, 'archive') },
    { label: 'Восстановить', icon: 'fa-box-open', onSelect: () => restore(ev), hidden: !eventAllows(ev.status, 'restore') },
    { label: 'Отменить', icon: 'fa-ban', onSelect: () => cancel(ev), hidden: !eventAllows(ev.status, 'cancel'), danger: true },
    { label: 'Удалить', icon: 'fa-trash', onSelect: () => remove(ev), hidden: !eventAllows(ev.status, 'delete'), danger: true },
  ];

  const quickAction = (ev: AdminEventListDto) =>
    ev.status === 'Draft' ? <Button size="sm" loading={busyId === ev.id} onClick={() => publish(ev)}><i className="fas fa-upload" />Опубликовать</Button>
    : ev.status === 'Published' && hasEnded(ev.endsAt) ? <Button size="sm" variant="secondary" loading={busyId === ev.id} onClick={() => complete(ev)}><i className="fas fa-flag-checkered" />Завершить</Button>
    : null;

  const filtered = !!(searchInput || status);
  const empty = !loading && !failed && events.length === 0;
  const pageIds = events.map(e => e.id);

  // Состав выделения по статусам. Отмеченные вручную записи всегда загружены — их статусы известны; для «всех
  // результатов» берутся числа по фильтру с сервера минус снятые вручную.
  const composition: StatusCounts = {};
  if (selection.allMatching) {
    Object.assign(composition, filterCounts);
    for (const id of selection.excluded) {
      const st = list.known.get(id)?.status;
      if (st && composition[st]) composition[st] = composition[st]! - 1;
    }
  } else {
    for (const id of selection.ids) {
      const st = list.known.get(id)?.status;
      if (st) composition[st] = (composition[st] ?? 0) + 1;
    }
  }

  // Массовые действия строятся по фактическому составу выделения: у каждого — сколько записей оно затронет; не
  // подходящих ни одной записи нет вовсе. Отправляются только подходящие, сервер перепроверяет актуальный статус.
  const bulkActions: BulkAction[] = BULK.map(b => {
    const k = eligibleCount(composition, b.action);
    return {
      key: b.action, group: b.group, label: `${b.label} — ${k}`, icon: b.icon, danger: b.danger, hidden: k === 0,
      onRun: () => bulk.run({
        action: b.action, title: b.title, confirmLabel: b.confirmLabel, danger: b.danger, doneLabel: b.doneLabel,
        eligible: k, intro: `Вы собираетесь ${b.verb} ${k} ${plural(k, b.noun)}.`, message: b.consequences,
        pick: id => { const st = list.known.get(id)?.status; return st ? eventAllows(st, b.action) : true; },
      }),
    };
  });
  const summary = selection.count > 0 && (
    <span className="flex flex-wrap items-center gap-1.5 text-[12px] text-ink-500" aria-label="Состав выделения">
      {EVENT_STATUSES.filter(st => (composition[st] ?? 0) > 0).map(st => (
        <span key={st} className="rounded-full border border-line px-2 py-0.5 tabular-nums">{STATUS_PLURAL[st]}: {composition[st]}</span>
      ))}
    </span>
  );
  const bar = <BulkBar selection={selection} pageIds={pageIds} list={list} actions={bulkActions} busy={bulk.busy} summary={summary} />;
  const itemProps = (ev: AdminEventListDto) => ({
    ev, menu: menuFor(ev), quick: quickAction(ev), onOpen: () => edit(ev),
    selecting: selection.isSelectionMode, selected: selection.isSelected(ev.id), onToggle: () => selection.toggle(ev.id), lazy: list.all,
  });

  return (
    <div className="space-y-5">
      <PageHeader title="Мероприятия" description="Создание, публикация и ведение мероприятий платформы."
        actions={<Button onClick={() => { setSelectedEvent(null); setIsFormOpen(true); }}><i className="fas fa-plus" />Создать мероприятие</Button>} />

      <div className="flex flex-wrap items-center gap-3">
        <Segmented label="Статус" options={statusFilters} value={status} onChange={setStatus} />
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

/** Дата начала «26 ДЕК». `onPhoto` — плашка поверх обложки: матовое стекло, читается на любом фото. */
function DateBlock({ iso, onPhoto = false }: { iso: string; onPhoto?: boolean }) {
  const d = new Date(iso);
  const tone = onPhoto
    ? 'bg-surface/85 text-ink-900 border border-white/10 shadow-lg backdrop-blur-md'
    : 'bg-brand-50 text-brand-700';
  return (
    <div className={`w-14 shrink-0 rounded-control text-center py-2 leading-none ${tone}`}>
      <div className="text-xl font-bold font-heading">{siteParts(d).d}</div>
      <div className={`text-[10px] font-semibold uppercase tracking-wide mt-1 ${onPhoto ? 'text-brand-700' : ''}`}>{MONTHS[siteParts(d).m - 1]}</div>
    </div>
  );
}

/** Статус поверх фото: подложка, чтобы бейдж не терялся на светлых и пёстрых снимках. */
function PhotoBadge({ children }: { children: React.ReactNode }) {
  return <span className="inline-flex rounded-full bg-surface/80 shadow-lg backdrop-blur-md">{children}</span>;
}

/** «Опубликуется 20 дек., 10:00» — только у черновика с назначенной публикацией. */
const scheduledLabel = (ev: AdminEventListDto): string | null =>
  ev.status === 'Draft' && ev.scheduledPublishAt
    ? `Опубликуется ${new Date(ev.scheduledPublishAt).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`
    : null;

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
/** «пт, 12:00» — день недели рядом со временем: дата уже крупно на плашке. */
const dayTimeOf = (iso: string) => `${new Date(iso).toLocaleDateString('ru-RU', { weekday: 'short' })}, ${timeOf(iso)}`;

function EventCard({ ev, menu, quick, onOpen, selecting, selected, onToggle, lazy }: ItemProps) {
  return (
    <article className={`flex flex-col overflow-hidden rounded-card border border-line bg-surface shadow-card hover:border-line-strong transition-colors ${lazy ? 'cv-auto' : ''} ${selectedRowCls(selected)}`}
      style={lazy ? { containIntrinsicSize: 'auto 26rem' } : undefined}>
      {/* Обложка: дата начала — плашкой в углу фото, статус — справа сверху. Клик по фото открывает редактирование. */}
      <div className="relative">
        <button type="button" onClick={onOpen} tabIndex={-1} aria-hidden className="block w-full">
          <AdminCover src={ev.coverImageUrl} icon="fa-calendar" className="aspect-[16/9]">
            <span className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-black/30 pointer-events-none" aria-hidden />
            <span className="absolute bottom-3 left-3"><DateBlock iso={ev.startsAt} onPhoto /></span>
            <span className="absolute top-3 right-3"><PhotoBadge><StatusBadge tone={STATUS_TONE[ev.status] ?? 'neutral'}>{STATUS_LABEL[ev.status] ?? ev.status}</StatusBadge></PhotoBadge></span>
          </AdminCover>
        </button>
        {selecting && (
          <span className="absolute top-3 left-3 grid place-items-center rounded-md bg-surface/80 p-1 shadow-lg backdrop-blur-md">
            <SelectBox checked={selected} onChange={onToggle} label={`Выбрать: ${ev.title}`} className="row-select" />
          </span>
        )}
      </div>
      <div className="px-4 pt-3.5 pb-3">
        <button type="button" onClick={onOpen} className="text-left" aria-label={`Редактировать: ${ev.title}`}>
          <h3 className="text-[15px] font-semibold text-ink-900 leading-snug line-clamp-2 hover:text-brand-700">{ev.title}</h3>
        </button>
        <p className="meta mt-1 whitespace-nowrap"><i className="far fa-clock mr-1.5" />{dayTimeOf(ev.startsAt)}</p>
      </div>
      {/* Отложенная публикация — отдельной строкой во всю ширину: в колонке со статусом она сужала заголовок и время. */}
      {scheduledLabel(ev) && <div className="-mt-1 px-4 pb-3"><StatusBadge tone="pending"><i className="far fa-clock mr-1" />{scheduledLabel(ev)}</StatusBadge></div>}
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
      <button type="button" onClick={onOpen} tabIndex={-1} aria-hidden className="shrink-0 hidden sm:block">
        <AdminCover src={ev.coverImageUrl} icon="fa-calendar" className="w-24 h-16 rounded-control" />
      </button>
      <DateBlock iso={ev.startsAt} />
      <div className="min-w-0 flex-1 basis-56">
        <div className="flex items-center gap-2 flex-wrap">
          <button type="button" onClick={onOpen} className="text-left" aria-label={`Редактировать: ${ev.title}`}>
            <h3 className="text-sm font-semibold text-ink-900 truncate hover:text-brand-700">{ev.title}</h3>
          </button>
          <StatusBadge tone={STATUS_TONE[ev.status] ?? 'neutral'}>{STATUS_LABEL[ev.status] ?? ev.status}</StatusBadge>
          {scheduledLabel(ev) && <StatusBadge tone="pending"><i className="far fa-clock mr-1" />{scheduledLabel(ev)}</StatusBadge>}
        </div>
        <p className="meta mt-1"><i className="far fa-clock mr-1.5" />{timeOf(ev.startsAt)}<i className="fas fa-location-dot mx-1.5 ml-3" />{ev.location}</p>
        <p className="meta mt-0.5"><i className="far fa-user mr-1.5" />{ev.createdBy}</p>
      </div>
      <div className="w-44 hidden md:block"><Occupancy approved={ev.approvedParticipations} max={capacityFromFreeSlots(ev.approvedParticipations, ev.freeSlots)} /></div>
      <div className="flex items-center gap-1 ml-auto">{quick}<ActionMenu actions={menu} label={`Действия: ${ev.title}`} /></div>
    </li>
  );
}
