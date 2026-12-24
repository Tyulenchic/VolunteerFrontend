import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { coordinationApi } from '../../api/coordination';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { useConfirm } from '../../components/ui/ConfirmDialog';
import { PageHeader } from '../../components/ui/PageHeader';
import { EmptyState, ErrorState } from '../../components/ui/PageStates';
import { Segmented } from '../../components/ui/Segmented';
import { ListSkeleton } from '../../components/ui/Skeleton';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { useNotification } from '../../context/NotificationContext';
import { useLatestRequest } from '../../hooks/useListHelpers';
import type { Board, BringItem, CoordinationEvent, Need, Task, TaskLifecycle, Team } from '../../types/coordination';
import { adminErrorMessage } from '../../utils/adminErrors';
import { NEED_LOOK, TASK_LIFECYCLE_LOOK, TASK_MOVES, formatDateTime, placeOf } from '../../utils/coordination';
import { EventPicker, PICKER_PAGE, type PickedEvent } from './EventPicker';
import { NeedForm, TaskForm, TeamForm } from './forms';
import { InviteDialog } from './InviteDialog';
import { useAuth } from '../../context/AuthContext';

type Tab = 'tasks' | 'teams' | 'needs' | 'bring' | 'people';
type Dialog =
  | { kind: 'team'; team: Team | null }
  | { kind: 'task'; task: Task | null }
  | { kind: 'need'; need: Need | null };

/**
 * Что открыть, если мероприятие не выбрано в адресе: ближайшее опубликованное, которое ещё не закончилось;
 * если таких нет — самое свежее из опубликованных; если опубликованных нет вовсе — первое в списке.
 */
export function defaultEventId(events: CoordinationEvent[], now: number = Date.now()): string | null {
  const published = events.filter(e => e.status === 'Published');
  const upcoming = published
    .filter(e => Date.parse(e.endsAt) >= now)
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  const latest = [...published].sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt));
  return (upcoming[0] ?? latest[0] ?? events[0])?.id ?? null;
}

/** Организация мероприятия: команды, задачи с исполнителями и часами, потребности в ресурсах. */
export function CoordinationPage() {
  const { notify } = useNotification();
  const [params, setParams] = useSearchParams();
  const eventId = params.get('eventId');
  const [events, setEvents] = useState<CoordinationEvent[] | null>(null);
  const [eventsError, setEventsError] = useState<string | null>(null);

  const loadEvents = useCallback(() => {
    setEventsError(null);
    // Первая страница нужна, чтобы открыть ближайшее мероприятие; остальное подгружает сам выбор мероприятия.
    coordinationApi.events({ take: PICKER_PAGE })
      .then(page => setEvents(page.items))
      .catch(err => setEventsError(adminErrorMessage(err, 'Не удалось загрузить мероприятия.')));
  }, []);
  useEffect(loadEvents, [loadEvents]);

  const selected = eventId ?? (events ? defaultEventId(events) : null);
  // Что показать на кнопке выбора: из списка, а если мероприятия там нет (дальше 30-го) — из открытой доски.
  const [boardEvent, setBoardEvent] = useState<PickedEvent | null>(null);
  const picked = events?.find(e => e.id === selected) ?? (boardEvent?.id === selected ? boardEvent : null);

  return (
    <div className="space-y-5">
      <PageHeader title="Задачи и команды" description="Распределите волонтёров по командам и задачам, назначьте ответственных и ведите задачу от черновика до выполнения." />
      {eventsError ? <ErrorState message={eventsError} onRetry={loadEvents} />
        : !events ? <ListSkeleton />
        : events.length === 0 && !eventId ? <EmptyState icon="fa-calendar-days" title="Мероприятий пока нет" hint="Создайте мероприятие — после этого здесь можно будет собирать команды и раздавать задачи." />
        : (
          <>
            <div>
              <span className="block text-[13px] font-medium text-ink-700 mb-1.5">Мероприятие</span>
              <EventPicker selected={picked} onChange={id => setParams({ eventId: id })} />
            </div>
            {selected && <EventBoard key={selected} eventId={selected} notify={notify} onChanged={loadEvents} onLoaded={setBoardEvent} />}
          </>
        )}
    </div>
  );
}

function EventBoard({ eventId, notify, onChanged, onLoaded }: {
  eventId: string; notify: (m: string, t?: 'success' | 'error' | 'info') => void; onChanged: () => void;
  onLoaded: (event: PickedEvent) => void;
}) {
  const confirm = useConfirm();
  const begin = useLatestRequest();
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('tasks');
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [inviting, setInviting] = useState(false);
  // Одно действие за раз: пока запрос идёт, кнопки и списки доски заблокированы (защита от двойного клика).
  const [pending, setPending] = useState(false);
  const pendingRef = useRef(false);
  const { isAdmin } = useAuth();

  const load = useCallback(async () => {
    const isCurrent = begin();
    setError(null);
    try {
      const data = await coordinationApi.board(eventId);
      if (isCurrent()) { setBoard(data); onLoaded(data.event); }
    } catch (err) {
      if (isCurrent()) setError(adminErrorMessage(err, 'Не удалось загрузить данные мероприятия.'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId]);
  useEffect(() => { void load(); }, [load]);

  /** Одно действие: выполнить, сообщить, перечитать доску. Окно закрывается только при успехе. */
  const run = async (action: () => Promise<unknown>, done: string) => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    try {
      try {
        await action();
        notify(done);
        setDialog(null);
      } catch (err) {
        notify(adminErrorMessage(err, 'Не удалось выполнить действие.'), 'error');
      }
      await load();
      onChanged(); // числа в списке мероприятий («на проверке») меняются вместе с доской
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  };

  const remove = async (message: string, action: () => Promise<unknown>, done: string) => {
    if (await confirm({ message, confirmLabel: 'Удалить' })) await run(action, done);
  };

  if (error && !board) return <ErrorState message={error} onRetry={load} />;
  if (!board) return <ListSkeleton />;
  const editable = board.event.editable;

  return (
    <div className="space-y-4">
      <p className="meta">
        {board.event.location} · {formatDateTime(board.event.startsAt)}
        {board.event.organizationName && <> · {board.event.organizationName}</>}
        {' · '}<Link to={`/events/${board.event.id}`} className="hover:underline">страница мероприятия</Link>
      </p>
      {/* Доска уже на экране: сбой перечитывания не убирает её вместе с открытым окном и набранным текстом. */}
      {error && (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-danger-700">
          <span className="min-w-0 break-words">{error} На экране прежние данные.</span>
          <Button size="sm" variant="secondary" onClick={() => void load()}>Повторить</Button>
        </div>
      )}
      {!editable && <p role="status" className="text-sm text-warning-700">Мероприятие отменено или в архиве: изменения недоступны.</p>}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented<Tab> label="Раздел" value={tab} onChange={setTab} options={[
          { value: 'tasks', label: `Задачи (${board.tasks.length})` },
          { value: 'teams', label: `Команды (${board.teams.length})` },
          { value: 'needs', label: `Ресурсы (${board.needs.length})` },
          { value: 'bring', label: `Взять с собой (${board.bringItems?.length ?? 0})` },
          { value: 'people', label: `Участники (${board.participants.length})` },
        ]} />
        {editable && tab === 'tasks' && <Button size="sm" onClick={() => setDialog({ kind: 'task', task: null })}><i className="fas fa-plus" aria-hidden /> Новая задача</Button>}
        {editable && tab === 'people' && board.event.status === 'Published' && new Date(board.event.endsAt) > new Date() && (
          <Button size="sm" onClick={() => setInviting(true)}><i className="fas fa-envelope-open-text" aria-hidden /> Пригласить</Button>
        )}
        {editable && tab === 'teams' && <Button size="sm" onClick={() => setDialog({ kind: 'team', team: null })}><i className="fas fa-plus" aria-hidden /> Новая команда</Button>}
        {editable && tab === 'needs' && <Button size="sm" onClick={() => setDialog({ kind: 'need', need: null })}><i className="fas fa-plus" aria-hidden /> Добавить ресурс</Button>}
      </div>

      {tab === 'tasks' && (board.tasks.length === 0
        ? <EmptyState icon="fa-list-check" title="Задач пока нет" hint="Добавьте задачу и выберите исполнителей из одобренных участников." />
        : board.tasks.map(task => (
          <TaskCard key={task.id} task={task} board={board} editable={editable} pending={pending}
            onEdit={() => setDialog({ kind: 'task', task })}
            onDelete={() => remove(`Удалить задачу «${task.title}»?`, () => coordinationApi.deleteTask(task.id), 'Задача удалена')}
            onAssign={userId => run(() => coordinationApi.assign(task.id, { userIds: [userId] }), 'Исполнитель назначен')}
            onAssignTeam={() => run(() => coordinationApi.assign(task.id, { wholeTeam: true }), 'Команда назначена на задачу')}
            onUnassign={(id, who) => remove(`Снять ${who} с задачи?`, () => coordinationApi.unassign(id), 'Исполнитель снят')}
            onStatus={to => run(() => coordinationApi.taskStatus(task.id, to), `Задача: ${TASK_LIFECYCLE_LOOK[to].label.toLowerCase()}`)} />
        )))}

      {tab === 'teams' && (board.teams.length === 0
        ? <EmptyState icon="fa-people-group" title="Команд пока нет" hint="Команда объединяет участников одного направления под ответственным." />
        : board.teams.map(team => {
          const free = board.participants.filter(p => !team.members.some(m => m.userId === p.userId));
          return (
            <Card key={team.id} className="p-5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="card-title">{team.name}</h2>
                  <p className="meta">{team.direction ?? 'Без направления'}{placeOf(team) && ` · ${placeOf(team)}`} · ответственный: {team.leaderName ?? 'не назначен'}</p>
                  {team.description && <p className="text-sm text-ink-500 mt-1 break-words">{team.description}</p>}
                </div>
                {editable && (
                  <div className="flex gap-2">
                    <Button size="sm" variant="secondary" onClick={() => setDialog({ kind: 'team', team })}>Изменить</Button>
                    <Button size="sm" variant="ghost" disabled={pending} onClick={() => remove(`Удалить команду «${team.name}»? Задачи останутся без команды.`, () => coordinationApi.deleteTeam(team.id), 'Команда удалена')}>Удалить</Button>
                  </div>
                )}
              </div>
              <ul className="flex flex-wrap gap-2" aria-label={`Участники команды ${team.name}`}>
                {team.members.map(m => (
                  <li key={m.userId} className="inline-flex items-center gap-2 rounded-full border border-line px-3 py-1 text-sm text-ink-700">
                    {m.name}
                    {editable && <button type="button" disabled={pending} className="disabled:opacity-50" aria-label={`Убрать из команды: ${m.name}`} onClick={() => run(() => coordinationApi.removeMember(team.id, m.userId), 'Участник убран из команды')}><i className="fas fa-xmark" aria-hidden /></button>}
                  </li>
                ))}
                {team.members.length === 0 && <li className="meta">В команде пока никого</li>}
              </ul>
              {editable && free.length > 0 && (
                <select aria-label={`Добавить в команду ${team.name}`} className="px-3 py-2 text-sm" value="" disabled={pending}
                  onChange={e => { if (e.target.value) void run(() => coordinationApi.addMember(team.id, e.target.value), 'Участник добавлен'); }}>
                  <option value="">Добавить участника…</option>
                  {free.map(p => <option key={p.userId} value={p.userId}>{p.name}</option>)}
                </select>
              )}
            </Card>
          );
        }))}

      {tab === 'needs' && (board.needs.length === 0
        ? <EmptyState icon="fa-box-open" title="Потребности не указаны" hint="Запишите, какие материалы и ресурсы нужны, и отмечайте, сколько уже получено." />
        : (
          <Card>
            <ul className="divide-y divide-line">
              {board.needs.map(need => (
                <li key={need.id} className="flex flex-wrap items-center gap-3 px-5 py-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-ink-900">{need.name}</span>
                      <StatusBadge tone={NEED_LOOK[need.status].tone}>{NEED_LOOK[need.status].label}</StatusBadge>
                    </div>
                    <p className="text-sm text-ink-500">Получено {need.quantityReceived} из {need.quantityNeeded} {need.unit} · ответственный: {need.responsibleName ?? 'не назначен'}</p>
                    {need.note && <p className="meta">{need.note}</p>}
                  </div>
                  {editable && (
                    <div className="flex gap-2">
                      <Button size="sm" variant="secondary" onClick={() => setDialog({ kind: 'need', need })}>Изменить</Button>
                      <Button size="sm" variant="ghost" disabled={pending} onClick={() => remove(`Удалить «${need.name}»?`, () => coordinationApi.deleteNeed(need.id), 'Потребность удалена')}>Удалить</Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        ))}

      {/* Список остаётся в памяти и на других вкладках: набранные, но не сохранённые строки не пропадают. */}
      <div hidden={tab !== 'bring'}>
        <BringListEditor key={JSON.stringify(board.bringItems ?? [])} items={board.bringItems ?? []} editable={editable}
          onSave={items => run(() => coordinationApi.saveBringItems(eventId, items), 'Список сохранён')} />
      </div>

      {tab === 'people' && (board.participants.length === 0
        ? <EmptyState icon="fa-users" title="Одобренных участников нет" hint="Участники появятся после одобрения заявок на мероприятие." />
        : (
          <Card>
            <ul className="divide-y divide-line">
              {board.participants.map(p => (
                <li key={p.userId} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                  <Link to={`/users/${p.userId}`} className="font-medium text-ink-900 hover:underline no-underline">{p.name}</Link>
                  <span className="meta">{p.status === 'AttendanceConfirmed' ? 'присутствие подтверждено' : 'заявка одобрена'}</span>
                  {wishedTitles(board, p.wishedTaskIds).length > 0 && (
                    <p className="meta w-full">Хочет выполнять: {wishedTitles(board, p.wishedTaskIds).join(', ')}</p>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        ))}

      {inviting && <InviteDialog eventId={eventId} eventTitle={board.event.title} isAdmin={isAdmin} onClose={() => { setInviting(false); void load(); }} />}
      {dialog?.kind === 'team' && <TeamForm board={board} team={dialog.team} onClose={() => setDialog(null)}
        onSave={input => run(() => dialog.team ? coordinationApi.updateTeam(dialog.team.id, input) : coordinationApi.createTeam(eventId, input), 'Команда сохранена')} />}
      {dialog?.kind === 'task' && <TaskForm board={board} task={dialog.task} onClose={() => setDialog(null)}
        onSave={input => run(() => dialog.task ? coordinationApi.updateTask(dialog.task.id, input) : coordinationApi.createTask(eventId, input), 'Задача сохранена')} />}
      {dialog?.kind === 'need' && <NeedForm board={board} need={dialog.need} onClose={() => setDialog(null)}
        onSave={input => run(() => dialog.need ? coordinationApi.updateNeed(dialog.need.id, input) : coordinationApi.createNeed(eventId, input), 'Потребность сохранена')} />}
    </div>
  );
}

function TaskCard({ task, board, editable, pending, onEdit, onDelete, onAssign, onAssignTeam, onUnassign, onStatus }: {
  task: Task; board: Board; editable: boolean; /** идёт другое действие доски — кнопки заблокированы */ pending: boolean;
  onEdit: () => void; onDelete: () => void; onAssign: (userId: string) => void; onAssignTeam: () => void;
  onUnassign: (id: string, who: string) => void; onStatus: (to: TaskLifecycle) => void;
}) {
  const free = board.participants.filter(p => !task.assignments.some(a => a.userId === p.userId));
  const look = TASK_LIFECYCLE_LOOK[task.taskStatus] ?? TASK_LIFECYCLE_LOOK.Draft;
  const closed = task.taskStatus === 'Completed' || task.taskStatus === 'Cancelled';
  const full = task.freeSeats === 0;
  return (
    <Card className="p-5 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="card-title min-w-0">{task.title}</h2>
            <StatusBadge tone={look.tone}>{look.label}</StatusBadge>
            {task.overdue && <StatusBadge tone="error">Просрочена</StatusBadge>}
            {task.volunteersNeeded !== null && (
              <StatusBadge tone={task.overLimit ? 'warning' : full ? 'success' : 'neutral'}>
                {task.assignments.length} из {task.volunteersNeeded}
              </StatusBadge>
            )}
          </div>
          <p className="meta">
            {task.direction ?? 'Без направления'}
            {task.teamName && <> · команда «{task.teamName}»</>}
            {placeOf(task) && <> · <i className="fas fa-location-dot mx-0.5" aria-hidden />{placeOf(task)}</>}
            {' · '}ответственный: {task.responsibleName ?? 'не назначен'}
            {task.startsAt && <> · начало {formatDateTime(task.startsAt)}</>}
            {task.dueAt && <> · срок {formatDateTime(task.dueAt)}</>}
          </p>
          {task.taskStatus === 'Draft' && <p className="meta mt-0.5"><i className="far fa-eye-slash mr-1" aria-hidden />Черновик видят только организаторы и администраторы. Исполнители узнают о задаче, когда вы её опубликуете.</p>}
          {task.description && <p className="text-sm text-ink-500 mt-1 whitespace-pre-line break-words">{task.description}</p>}
        </div>
        {editable && (
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={onEdit}>Изменить</Button>
            <Button size="sm" variant="ghost" disabled={pending} onClick={onDelete}>Удалить</Button>
          </div>
        )}
      </div>

      {editable && (
        <div className="flex flex-wrap gap-2" role="group" aria-label={`Статус задачи: ${task.title}`}>
          {TASK_MOVES[task.taskStatus]?.map(m => (
            <Button key={m.to} size="sm" variant={m.to === 'Published' || m.to === 'Completed' ? 'success' : m.to === 'Cancelled' ? 'ghost' : 'secondary'}
              disabled={pending} onClick={() => onStatus(m.to)}>{m.label}</Button>
          ))}
        </div>
      )}

      {task.assignments.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label={`Исполнители задачи ${task.title}`}>
          {task.assignments.map(a => (
            <li key={a.id} className="inline-flex items-center gap-2 rounded-full border border-line px-3 py-1 text-sm text-ink-700">
              {a.userName}
              {editable && <button type="button" disabled={pending} className="disabled:opacity-50" aria-label={`Снять с задачи: ${a.userName}`} onClick={() => onUnassign(a.id, a.userName)}><i className="fas fa-xmark" aria-hidden /></button>}
            </li>
          ))}
        </ul>
      )}

      {editable && !closed && (
        <div className="flex flex-wrap gap-2">
          {free.length > 0 && !full && (
            <select aria-label={`Назначить исполнителя: ${task.title}`} className="px-3 py-2 text-sm" value="" disabled={pending} onChange={e => { if (e.target.value) onAssign(e.target.value); }}>
              <option value="">Назначить исполнителя…</option>
              {free.map(p => <option key={p.userId} value={p.userId}>{p.name}</option>)}
            </select>
          )}
          {board.participants.length === 0 && <p className="meta">Исполнителей можно будет назначить, когда появятся одобренные участники мероприятия.</p>}
          {task.teamId && !full && <Button size="sm" variant="secondary" disabled={pending} onClick={onAssignTeam}>Назначить всю команду</Button>}
        </div>
      )}
    </Card>
  );
}

const MAX_BRING = 50;

/** «Что взять с собой»: список целиком сохраняется одной кнопкой и сразу виден на странице мероприятия. */
function BringListEditor({ items, editable, onSave }: { items: BringItem[]; editable: boolean; onSave: (items: { name: string; quantity: string | null }[]) => Promise<void> }) {
  const [rows, setRows] = useState(() => items.map(i => ({ name: i.name, quantity: i.quantity ?? '' })));
  const [busy, setBusy] = useState(false);
  const set = (i: number, patch: Partial<{ name: string; quantity: string }>) => setRows(r => r.map((row, k) => (k === i ? { ...row, ...patch } : row)));
  const clean = rows.filter(r => r.name.trim() !== '').map(r => ({ name: r.name.trim(), quantity: r.quantity.trim() || null }));
  // Строка с количеством, но без названия молча не удаляется: просим дописать её или убрать.
  const unnamed = rows.findIndex(r => r.name.trim() === '' && r.quantity.trim() !== '');
  const changed = JSON.stringify(clean) !== JSON.stringify(items.map(i => ({ name: i.name, quantity: i.quantity })));
  return (
    <Card className="p-5 space-y-3">
      <p className="meta">Список виден всем на странице мероприятия под описанием. Например: перчатки, вода, удобная обувь.</p>
      {rows.length === 0 && <p className="meta">Список пуст.</p>}
      <ul className="space-y-2">
        {rows.map((r, i) => (
          <li key={i} className="flex flex-wrap gap-2">
            <input aria-label={`Что взять, строка ${i + 1}`} className="min-w-0 flex-1 px-3 py-2 text-sm" value={r.name} maxLength={150} disabled={!editable}
              onChange={e => set(i, { name: e.target.value })} placeholder="Что взять" />
            <input aria-label={`Сколько, строка ${i + 1}`} className="w-36 px-3 py-2 text-sm" value={r.quantity} maxLength={50} disabled={!editable}
              onChange={e => set(i, { quantity: e.target.value })} placeholder="Сколько (необязательно)" />
            {editable && <Button size="sm" variant="ghost" aria-label={`Убрать строку ${i + 1}`} onClick={() => setRows(rs => rs.filter((_, k) => k !== i))}><i className="fas fa-xmark" aria-hidden /></Button>}
          </li>
        ))}
      </ul>
      {unnamed >= 0 && <p role="alert" className="text-sm text-danger-700">Строка {unnamed + 1}: напишите, что взять, или уберите строку.</p>}
      {editable && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" disabled={rows.length >= MAX_BRING} onClick={() => setRows(rs => [...rs, { name: '', quantity: '' }])}>
            <i className="fas fa-plus" aria-hidden /> Добавить строку
          </Button>
          <Button size="sm" loading={busy} disabled={!changed || unnamed >= 0} onClick={async () => { setBusy(true); try { await onSave(clean); } finally { setBusy(false); } }}>Сохранить список</Button>
        </div>
      )}
    </Card>
  );
}

/** Названия задач, которые участник отметил в заявке или приглашении; удалённые задачи пропускаются. */
function wishedTitles(board: Board, ids: string[] | undefined): string[] {
  return (ids ?? []).map(id => board.tasks.find(t => t.id === id)?.title).filter((t): t is string => Boolean(t));
}
