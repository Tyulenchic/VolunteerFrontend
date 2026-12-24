import { useState, type FormEvent, type ReactNode } from 'react';
import { Modal } from '../../components/Modal';
import { Button } from '../../components/ui/Button';
import { useCloseGuard, useFormDirty } from '../../hooks/useCloseGuard';
import { Field } from '../../components/ui/Input';
import type { NeedInput, TaskInput, TeamInput } from '../../api/coordination';
import type { Board, Need, Task, Team } from '../../types/coordination';
import { CITIES, DIRECTIONS, DISTRICTS, formatDateTime, fromLocalInput, TASK_DAYS_AFTER_EVENT, TASK_DAYS_BEFORE_EVENT, taskDatesError, taskWindow, toLocalInput } from '../../utils/coordination';

const control = 'w-full px-3 py-2 text-sm';

/** Общая оболочка окна с формой: кнопки внизу, повторное нажатие во время сохранения невозможно. */
export function FormModal({ title, submitLabel, onClose, onSubmit, children, disabled, values }: {
  title: string; submitLabel: string; onClose: () => void; onSubmit: () => Promise<void>; children: ReactNode; disabled?: boolean;
  /** Введённое в форму: если оно изменилось, закрытие окна сначала спрашивает. */
  values?: unknown;
}) {
  const [busy, setBusy] = useState(false);
  const dirty = useFormDirty(values ?? null);
  const requestClose = useCloseGuard(() => dirty, onClose, busy);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try { await onSubmit(); } finally { setBusy(false); }
  };
  return (
    <Modal isOpen onClose={requestClose} title={title}>
      <form onSubmit={submit} className="space-y-4">
        {children}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={requestClose} disabled={busy}>Отмена</Button>
          <Button type="submit" loading={busy} disabled={disabled}>{submitLabel}</Button>
        </div>
      </form>
    </Modal>
  );
}

function PersonSelect({ label, value, onChange, people }: { label: string; value: string; onChange: (v: string) => void; people: Board['people'] }) {
  return (
    <Field label={label}>
      <select className={control} value={value} onChange={e => onChange(e.target.value)}>
        <option value="">Не назначен</option>
        {people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
    </Field>
  );
}

function DirectionInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <Field label="Направление деятельности">
      <input className={control} value={value} onChange={e => onChange(e.target.value)} maxLength={100} list="coordination-directions" />
      <datalist id="coordination-directions">{DIRECTIONS.map(d => <option key={d} value={d} />)}</datalist>
    </Field>
  );
}

/** Необязательные город и район, где работает команда или выполняется задача. */
function PlaceInputs({ city, district, onCity, onDistrict }: { city: string; district: string; onCity: (v: string) => void; onDistrict: (v: string) => void }) {
  return (
    <div className="grid sm:grid-cols-2 gap-4">
      <Field label="Город (необязательно)">
        <input className={control} value={city} onChange={e => onCity(e.target.value)} maxLength={100} list="coordination-cities" />
        <datalist id="coordination-cities">{CITIES.map(c => <option key={c} value={c} />)}</datalist>
      </Field>
      <Field label="Район (необязательно)">
        <input className={control} value={district} onChange={e => onDistrict(e.target.value)} maxLength={100} list="coordination-districts" />
        <datalist id="coordination-districts">{DISTRICTS.map(d => <option key={d} value={d} />)}</datalist>
      </Field>
    </div>
  );
}

function ParticipantChecklist({ label, participants, selected, onChange }: {
  label: string; participants: Board['participants']; selected: string[]; onChange: (ids: string[]) => void;
}) {
  const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter(x => x !== id) : [...selected, id]);
  return (
    <fieldset>
      <legend className="block text-[13px] font-medium text-ink-700 mb-1.5">{label}</legend>
      {participants.length === 0 ? (
        <p className="meta">Пока нет одобренных участников: сначала примите заявки на мероприятие.</p>
      ) : (
        <ul className="max-h-40 overflow-y-auto space-y-1.5 rounded-lg border border-line p-3">
          {participants.map(p => (
            <li key={p.userId}>
              <label className="flex items-center gap-2 text-sm text-ink-700">
                <input type="checkbox" checked={selected.includes(p.userId)} onChange={() => toggle(p.userId)} />
                {p.name}
              </label>
            </li>
          ))}
        </ul>
      )}
    </fieldset>
  );
}

export function TeamForm({ board, team, onClose, onSave }: {
  board: Board; team: Team | null; onClose: () => void; onSave: (input: TeamInput) => Promise<void>;
}) {
  const [name, setName] = useState(team?.name ?? '');
  const [direction, setDirection] = useState(team?.direction ?? '');
  const [description, setDescription] = useState(team?.description ?? '');
  const [leaderId, setLeaderId] = useState(team?.leaderId ?? '');
  const [city, setCity] = useState(team?.city ?? '');
  const [district, setDistrict] = useState(team?.district ?? '');
  const [members, setMembers] = useState<string[]>([]);
  return (
    <FormModal title={team ? 'Изменить команду' : 'Новая команда'} submitLabel="Сохранить" onClose={onClose} disabled={!name.trim()}
      values={[name, direction, description, leaderId, city, district, members]}
      onSubmit={() => onSave({
        name: name.trim(), direction: direction.trim() || null, description: description.trim() || null, leaderId: leaderId || null,
        city: city.trim() || null, district: district.trim() || null,
        ...(team ? {} : { memberIds: members }),
      })}>
      <Field label="Название команды"><input className={control} value={name} onChange={e => setName(e.target.value)} maxLength={100} required /></Field>
      <DirectionInput value={direction} onChange={setDirection} />
      <Field label="Описание"><textarea className={control} rows={2} value={description} onChange={e => setDescription(e.target.value)} maxLength={500} /></Field>
      <PlaceInputs city={city} district={district} onCity={setCity} onDistrict={setDistrict} />
      <PersonSelect label="Ответственный" value={leaderId} onChange={setLeaderId} people={board.people} />
      {!team && <ParticipantChecklist label="Участники команды" participants={board.participants} selected={members} onChange={setMembers} />}
    </FormModal>
  );
}

export function TaskForm({ board, task, onClose, onSave }: {
  board: Board; task: Task | null; onClose: () => void; onSave: (input: TaskInput) => Promise<void>;
}) {
  const [title, setTitle] = useState(task?.title ?? '');
  const [description, setDescription] = useState(task?.description ?? '');
  const [direction, setDirection] = useState(task?.direction ?? '');
  const [teamId, setTeamId] = useState(task?.teamId ?? '');
  const [responsibleId, setResponsibleId] = useState(task?.responsibleId ?? '');
  const [startsAt, setStartsAt] = useState(toLocalInput(task?.startsAt ?? null));
  const [dueAt, setDueAt] = useState(toLocalInput(task?.dueAt ?? null));
  const dateError = taskDatesError(board.event, fromLocalInput(startsAt), fromLocalInput(dueAt));
  const range = taskWindow(board.event);
  const eventMin = toLocalInput(range.from);
  const eventMax = toLocalInput(range.to);
  const [city, setCity] = useState(task?.city ?? '');
  const [district, setDistrict] = useState(task?.district ?? '');
  const [assignees, setAssignees] = useState<string[]>([]);
  const [publish, setPublish] = useState(false);
  return (
    <FormModal title={task ? 'Изменить задачу' : 'Новая задача'} submitLabel="Сохранить" onClose={onClose} disabled={!title.trim() || dateError !== null}
      values={[title, description, direction, teamId, responsibleId, startsAt, dueAt, city, district, assignees, publish]}
      onSubmit={() => onSave({
        title: title.trim(), description: description.trim() || null, direction: direction.trim() || null,
        teamId: teamId || null, responsibleId: responsibleId || null, startsAt: fromLocalInput(startsAt), dueAt: fromLocalInput(dueAt),
        city: city.trim() || null, district: district.trim() || null,
        ...(task ? {} : { assigneeIds: assignees, status: publish ? 'Published' : 'Draft' }),
      })}>
      <Field label="Название задачи"><input className={control} value={title} onChange={e => setTitle(e.target.value)} maxLength={200} required /></Field>
      <Field label="Что нужно сделать"><textarea className={control} rows={3} value={description} onChange={e => setDescription(e.target.value)} maxLength={2000} /></Field>
      <DirectionInput value={direction} onChange={setDirection} />
      <PlaceInputs city={city} district={district} onCity={setCity} onDistrict={setDistrict} />
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Команда">
          <select className={control} value={teamId} onChange={e => setTeamId(e.target.value)}>
            <option value="">Без команды</option>
            {board.teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </Field>
      </div>
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Начало"><input type="datetime-local" className={control} value={startsAt} min={eventMin} max={eventMax} onChange={e => setStartsAt(e.target.value)} /></Field>
        <Field label="Окончание (срок)"><input type="datetime-local" className={control} value={dueAt} min={eventMin} max={eventMax} onChange={e => setDueAt(e.target.value)} /></Field>
      </div>
      {dateError
        ? <p role="alert" className="text-sm text-danger-700">{dateError}</p>
        : <p className="meta">Необязательно. Время по Тирасполю. Мероприятие: {formatDateTime(board.event.startsAt)} – {formatDateTime(board.event.endsAt)}; задача может начаться за {TASK_DAYS_BEFORE_EVENT} дней до него и закончиться через {TASK_DAYS_AFTER_EVENT} дней после.</p>}
      <PersonSelect label="Ответственный" value={responsibleId} onChange={setResponsibleId} people={board.people} />
      {!task && <ParticipantChecklist label="Исполнители" participants={board.participants} selected={assignees} onChange={setAssignees} />}
      {!task && (
        <label className="flex items-start gap-2 text-sm text-ink-700">
          <input type="checkbox" className="mt-0.5" checked={publish} onChange={e => setPublish(e.target.checked)} />
          <span>Опубликовать сразу<span className="block meta">Иначе задача сохранится черновиком: её увидят только организаторы и администраторы, исполнители узнают о ней после публикации.</span></span>
        </label>
      )}
    </FormModal>
  );
}

export function NeedForm({ board, need, onClose, onSave }: {
  board: Board; need: Need | null; onClose: () => void; onSave: (input: NeedInput) => Promise<void>;
}) {
  const [name, setName] = useState(need?.name ?? '');
  const [unit, setUnit] = useState(need?.unit ?? 'шт');
  const [needed, setNeeded] = useState(String(need?.quantityNeeded ?? ''));
  const [received, setReceived] = useState(String(need?.quantityReceived ?? 0));
  const [note, setNote] = useState(need?.note ?? '');
  const [responsibleId, setResponsibleId] = useState(need?.responsibleId ?? '');
  const whole = (v: string, min: number) => /^\d+$/.test(v) && Number(v) >= min && Number(v) <= 1_000_000;
  const valid = name.trim() !== '' && unit.trim() !== '' && whole(needed, 1) && whole(received, 0);
  // Кнопка «Сохранить» выключена: говорим почему. Незаполненное «Требуется» и так помечено обязательным.
  const numberHint = needed !== '' && !whole(needed, 1) ? '«Требуется»: целое число цифрами, от 1 до 1 000 000.'
    : !whole(received, 0) ? '«Получено»: целое число цифрами, от 0 до 1 000 000.' : null;
  return (
    <FormModal title={need ? 'Изменить потребность' : 'Новая потребность'} submitLabel="Сохранить" onClose={onClose} disabled={!valid}
      values={[name, unit, needed, received, note, responsibleId]}
      onSubmit={() => onSave({
        name: name.trim(), unit: unit.trim(), quantityNeeded: Number(needed), quantityReceived: Number(received),
        note: note.trim() || null, responsibleId: responsibleId || null,
      })}>
      <Field label="Что нужно"><input className={control} value={name} onChange={e => setName(e.target.value)} maxLength={150} required /></Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Требуется"><input type="number" min={1} className={control} value={needed} onChange={e => setNeeded(e.target.value)} required /></Field>
        <Field label="Получено"><input type="number" min={0} className={control} value={received} onChange={e => setReceived(e.target.value)} /></Field>
        <Field label="Единица"><input className={control} value={unit} onChange={e => setUnit(e.target.value)} maxLength={30} required /></Field>
      </div>
      {numberHint && <p role="alert" className="text-sm text-danger-700">{numberHint}</p>}
      <Field label="Примечание"><textarea className={control} rows={2} value={note} onChange={e => setNote(e.target.value)} maxLength={500} /></Field>
      <PersonSelect label="Ответственный" value={responsibleId} onChange={setResponsibleId} people={board.people} />
    </FormModal>
  );
}
