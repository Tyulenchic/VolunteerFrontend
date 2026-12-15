import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { coordinationApi } from '../../api/coordination';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { useConfirm } from '../../components/ui/ConfirmDialog';
import { Field } from '../../components/ui/Input';
import { PageHeader } from '../../components/ui/PageHeader';
import { EmptyState, ErrorState } from '../../components/ui/PageStates';
import { Segmented } from '../../components/ui/Segmented';
import { ListSkeleton } from '../../components/ui/Skeleton';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { useNotification } from '../../context/NotificationContext';
import { useLatestRequest } from '../../hooks/useListHelpers';
import type { Board, CoordinationEvent, Need, Task, Team } from '../../types/coordination';
import { adminErrorMessage } from '../../utils/adminErrors';
import { ASSIGNMENT_LOOK, NEED_LOOK, TASK_LOOK, formatDateTime, formatHours, parseHours, placeOf } from '../../utils/coordination';
import { EventPicker, PICKER_PAGE, type PickedEvent } from './EventPicker';
import { FormModal, NeedForm, TaskForm, TeamForm } from './forms';

type Tab = 'tasks' | 'teams' | 'needs' | 'people';
type Dialog =
  | { kind: 'team'; team: Team | null }
  | { kind: 'task'; task: Task | null }
  | { kind: 'need'; need: Need | null }
  | { kind: 'accept'; id: string; who: string; hours: number | null }
  | { kind: 'return'; id: string; who: string };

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
      <PageHeader title="Задачи и команды" description="Распределите волонтёров по задачам и направлениям, назначьте ответственных и примите отработанные часы." />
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
    try {
      await action();
      notify(done);
      setDialog(null);
    } catch (err) {
      notify(adminErrorMessage(err, 'Не удалось выполнить действие.'), 'error');
    }
    await load();
    onChanged(); // числа в списке мероприятий («на проверке») меняются вместе с доской
  };

  const remove = async (message: string, action: () => Promise<unknown>, done: string) => {
    if (await confirm({ message, confirmLabel: 'Удалить' })) await run(action, done);
  };

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!board) return <ListSkeleton />;
  const editable = board.event.editable;

  return (
    <div className="space-y-4">
      <p className="meta">
        {board.event.location} · {formatDateTime(board.event.startsAt)}
        {board.event.organizationName && <> · {board.event.organizationName}</>}
        {' · '}<Link to={`/events/${board.event.id}`} className="hover:underline">страница мероприятия</Link>
      </p>
      {!editable && <p role="status" className="text-sm text-warning-700">Мероприятие отменено или в архиве: изменения недоступны.</p>}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented<Tab> label="Раздел" value={tab} onChange={setTab} options={[
          { value: 'tasks', label: `Задачи (${board.tasks.length})` },
          { value: 'teams', label: `Команды (${board.teams.length})` },
          { value: 'needs', label: `Ресурсы (${board.needs.length})` },
          { value: 'people', label: `Участники (${board.participants.length})` },
        ]} />
        {editable && tab === 'tasks' && <Button size="sm" onClick={() => setDialog({ kind: 'task', task: null })}><i className="fas fa-plus" aria-hidden /> Новая задача</Button>}
        {editable && tab === 'teams' && <Button size="sm" onClick={() => setDialog({ kind: 'team', team: null })}><i className="fas fa-plus" aria-hidden /> Новая команда</Button>}
        {editable && tab === 'needs' && <Button size="sm" onClick={() => setDialog({ kind: 'need', need: null })}><i className="fas fa-plus" aria-hidden /> Добавить ресурс</Button>}
      </div>

      {tab === 'tasks' && (board.tasks.length === 0
        ? <EmptyState icon="fa-list-check" title="Задач пока нет" hint="Добавьте задачу и выберите исполнителей из одобренных участников." />
        : board.tasks.map(task => (
          <TaskCard key={task.id} task={task} board={board} editable={editable}
            onEdit={() => setDialog({ kind: 'task', task })}
            onDelete={() => remove(`Удалить задачу «${task.title}»?`, () => coordinationApi.deleteTask(task.id), 'Задача удалена')}
            onAssign={userId => run(() => coordinationApi.assign(task.id, { userIds: [userId] }), 'Исполнитель назначен')}
            onAssignTeam={() => run(() => coordinationApi.assign(task.id, { wholeTeam: true }), 'Команда назначена на задачу')}
            onUnassign={(id, who) => remove(`Снять ${who} с задачи?`, () => coordinationApi.unassign(id), 'Исполнитель снят')}
            onAccept={(id, who, hours) => setDialog({ kind: 'accept', id, who, hours })}
            onReturn={(id, who) => setDialog({ kind: 'return', id, who })} />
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
                  {team.description && <p className="text-sm text-ink-500 mt-1">{team.description}</p>}
                </div>
                {editable && (
                  <div className="flex gap-2">
                    <Button size="sm" variant="secondary" onClick={() => setDialog({ kind: 'team', team })}>Изменить</Button>
                    <Button size="sm" variant="ghost" onClick={() => remove(`Удалить команду «${team.name}»? Задачи останутся без команды.`, () => coordinationApi.deleteTeam(team.id), 'Команда удалена')}>Удалить</Button>
                  </div>
                )}
              </div>
              <ul className="flex flex-wrap gap-2" aria-label={`Участники команды ${team.name}`}>
                {team.members.map(m => (
                  <li key={m.userId} className="inline-flex items-center gap-2 rounded-full border border-line px-3 py-1 text-sm text-ink-700">
                    {m.name}
                    {editable && <button type="button" aria-label={`Убрать из команды: ${m.name}`} onClick={() => run(() => coordinationApi.removeMember(team.id, m.userId), 'Участник убран из команды')}><i className="fas fa-xmark" aria-hidden /></button>}
                  </li>
                ))}
                {team.members.length === 0 && <li className="meta">В команде пока никого</li>}
              </ul>
              {editable && free.length > 0 && (
                <select aria-label={`Добавить в команду ${team.name}`} className="px-3 py-2 text-sm" value=""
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
                      <Button size="sm" variant="ghost" onClick={() => remove(`Удалить «${need.name}»?`, () => coordinationApi.deleteNeed(need.id), 'Потребность удалена')}>Удалить</Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        ))}

      {tab === 'people' && (board.participants.length === 0
        ? <EmptyState icon="fa-users" title="Одобренных участников нет" hint="Участники появятся после одобрения заявок на мероприятие." />
        : (
          <Card>
            <ul className="divide-y divide-line">
              {board.participants.map(p => (
                <li key={p.userId} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                  <Link to={`/users/${p.userId}`} className="font-medium text-ink-900 hover:underline no-underline">{p.name}</Link>
                  <span className="meta">{p.status === 'AttendanceConfirmed' ? 'присутствие подтверждено' : 'заявка одобрена'} · принято {formatHours(p.hours)}</span>
                </li>
              ))}
            </ul>
          </Card>
        ))}

      {dialog?.kind === 'team' && <TeamForm board={board} team={dialog.team} onClose={() => setDialog(null)}
        onSave={input => run(() => dialog.team ? coordinationApi.updateTeam(dialog.team.id, input) : coordinationApi.createTeam(eventId, input), 'Команда сохранена')} />}
      {dialog?.kind === 'task' && <TaskForm board={board} task={dialog.task} onClose={() => setDialog(null)}
        onSave={input => run(() => dialog.task ? coordinationApi.updateTask(dialog.task.id, input) : coordinationApi.createTask(eventId, input), 'Задача сохранена')} />}
      {dialog?.kind === 'need' && <NeedForm board={board} need={dialog.need} onClose={() => setDialog(null)}
        onSave={input => run(() => dialog.need ? coordinationApi.updateNeed(dialog.need.id, input) : coordinationApi.createNeed(eventId, input), 'Потребность сохранена')} />}
      {dialog?.kind === 'accept' && <AcceptForm who={dialog.who} reported={dialog.hours} onClose={() => setDialog(null)}
        onSave={(hours, comment) => run(() => coordinationApi.accept(dialog.id, hours, comment), 'Часы засчитаны')} />}
      {dialog?.kind === 'return' && <ReturnForm who={dialog.who} onClose={() => setDialog(null)}
        onSave={comment => run(() => coordinationApi.sendBack(dialog.id, comment), 'Отчёт возвращён на доработку')} />}
    </div>
  );
}

function TaskCard({ task, board, editable, onEdit, onDelete, onAssign, onAssignTeam, onUnassign, onAccept, onReturn }: {
  task: Task; board: Board; editable: boolean;
  onEdit: () => void; onDelete: () => void; onAssign: (userId: string) => void; onAssignTeam: () => void;
  onUnassign: (id: string, who: string) => void; onAccept: (id: string, who: string, hours: number | null) => void; onReturn: (id: string, who: string) => void;
}) {
  const free = board.participants.filter(p => !task.assignments.some(a => a.userId === p.userId));
  return (
    <Card className="p-5 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="card-title">{task.title}</h2>
            <StatusBadge tone={TASK_LOOK[task.status].tone}>{TASK_LOOK[task.status].label}</StatusBadge>
            {task.overdue && <StatusBadge tone="error">Просрочена</StatusBadge>}
          </div>
          <p className="meta">
            {task.direction ?? 'Без направления'}
            {task.teamName && <> · команда «{task.teamName}»</>}
            {placeOf(task) && <> · <i className="fas fa-location-dot mx-0.5" aria-hidden />{placeOf(task)}</>}
            {' · '}ответственный: {task.responsibleName ?? 'не назначен'}
            {task.dueAt && <> · срок {formatDateTime(task.dueAt)}</>}
          </p>
          {task.description && <p className="text-sm text-ink-500 mt-1 whitespace-pre-line">{task.description}</p>}
        </div>
        {editable && (
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={onEdit}>Изменить</Button>
            <Button size="sm" variant="ghost" onClick={onDelete}>Удалить</Button>
          </div>
        )}
      </div>

      {task.assignments.length > 0 && (
        <ul className="divide-y divide-line rounded-lg border border-line">
          {task.assignments.map(a => (
            <li key={a.id} className="flex flex-wrap items-start gap-3 px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-ink-900">{a.userName}</span>
                  <StatusBadge tone={ASSIGNMENT_LOOK[a.status].tone}>{ASSIGNMENT_LOOK[a.status].label}</StatusBadge>
                  {a.status === 'Accepted' && a.confirmedHours !== null && <span className="meta">засчитано {formatHours(a.confirmedHours)}</span>}
                  {a.status === 'Submitted' && a.reportedHours !== null && <span className="meta">заявлено {formatHours(a.reportedHours)}</span>}
                </div>
                {a.report && <p className="text-xs text-ink-500 mt-0.5">Отчёт: {a.report}</p>}
                {a.reviewComment && <p className="text-xs text-ink-400 mt-0.5">Комментарий: {a.reviewComment}</p>}
              </div>
              {editable && (
                <div className="flex flex-wrap gap-2">
                  {a.status !== 'Accepted' && <Button size="sm" variant="success" onClick={() => onAccept(a.id, a.userName, a.reportedHours)}>Принять часы</Button>}
                  {(a.status === 'Submitted' || a.status === 'Accepted') && <Button size="sm" variant="secondary" onClick={() => onReturn(a.id, a.userName)}>На доработку</Button>}
                  {a.status !== 'Accepted' && <Button size="sm" variant="ghost" onClick={() => onUnassign(a.id, a.userName)}>Снять</Button>}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {editable && (
        <div className="flex flex-wrap gap-2">
          {free.length > 0 && (
            <select aria-label={`Назначить исполнителя: ${task.title}`} className="px-3 py-2 text-sm" value="" onChange={e => { if (e.target.value) onAssign(e.target.value); }}>
              <option value="">Назначить исполнителя…</option>
              {free.map(p => <option key={p.userId} value={p.userId}>{p.name}</option>)}
            </select>
          )}
          {task.teamId && <Button size="sm" variant="secondary" onClick={onAssignTeam}>Назначить всю команду</Button>}
        </div>
      )}
    </Card>
  );
}

function AcceptForm({ who, reported, onClose, onSave }: { who: string; reported: number | null; onClose: () => void; onSave: (hours: number, comment: string) => Promise<void> }) {
  const [hours, setHours] = useState(reported === null ? '' : String(reported));
  const [comment, setComment] = useState('');
  const value = parseHours(hours);
  return (
    <FormModal title="Принять работу" submitLabel="Засчитать" onClose={onClose} disabled={value === null}
      onSubmit={async () => { if (value !== null) await onSave(value, comment); }}>
      <p className="text-sm text-ink-500">{who}</p>
      <Field label="Отработано часов" hint="От 0,1 до 200. Например: 2,5"><input inputMode="decimal" className="w-full px-3 py-2 text-sm" value={hours} onChange={e => setHours(e.target.value)} /></Field>
      <Field label="Комментарий (необязательно)"><textarea className="w-full px-3 py-2 text-sm" rows={2} maxLength={1000} value={comment} onChange={e => setComment(e.target.value)} /></Field>
    </FormModal>
  );
}

function ReturnForm({ who, onClose, onSave }: { who: string; onClose: () => void; onSave: (comment: string) => Promise<void> }) {
  const [comment, setComment] = useState('');
  return (
    <FormModal title="Вернуть на доработку" submitLabel="Вернуть" onClose={onClose} disabled={!comment.trim()} onSubmit={() => onSave(comment)}>
      <p className="text-sm text-ink-500">{who}</p>
      <Field label="Что нужно доработать"><textarea className="w-full px-3 py-2 text-sm" rows={3} maxLength={1000} value={comment} onChange={e => setComment(e.target.value)} /></Field>
    </FormModal>
  );
}
