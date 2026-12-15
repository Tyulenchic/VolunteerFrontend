import { fromDatetimeLocal, toDatetimeLocal } from './datetimeLocal';
import type { Tone } from '../components/ui/StatusBadge';
import type { AssignmentStatus, HelpCategory, HelpRequestStatus, NeedStatus, TaskLifecycle, TaskStatus } from '../types/coordination';

type Look = { label: string; tone: Tone };

export const ASSIGNMENT_LOOK: Record<AssignmentStatus, Look> = {
  Assigned: { label: 'Назначена', tone: 'neutral' },
  InProgress: { label: 'В работе', tone: 'brand' },
  Submitted: { label: 'На проверке', tone: 'pending' },
  Returned: { label: 'На доработке', tone: 'warning' },
  Accepted: { label: 'Принята', tone: 'success' },
};

export const TASK_LOOK: Record<TaskStatus, Look> = {
  Unassigned: { label: 'Нет исполнителей', tone: 'draft' },
  Assigned: { label: 'Назначена', tone: 'neutral' },
  InProgress: { label: 'В работе', tone: 'brand' },
  Review: { label: 'Ждёт проверки', tone: 'pending' },
  Done: { label: 'Выполнена', tone: 'success' },
};

export const TASK_LIFECYCLE_LOOK: Record<TaskLifecycle, Look> = {
  Draft: { label: 'Черновик', tone: 'draft' },
  Published: { label: 'Опубликована', tone: 'brand' },
  InProgress: { label: 'В работе', tone: 'pending' },
  Completed: { label: 'Выполнена', tone: 'success' },
  Cancelled: { label: 'Отменена', tone: 'neutral' },
};

/** Куда можно перевести задачу (те же правила проверяет сервер) и как назвать кнопку. */
export const TASK_MOVES: Record<TaskLifecycle, { to: TaskLifecycle; label: string }[]> = {
  Draft: [{ to: 'Published', label: 'Опубликовать' }, { to: 'Cancelled', label: 'Отменить' }],
  Published: [{ to: 'InProgress', label: 'Начать' }, { to: 'Completed', label: 'Выполнена' }, { to: 'Draft', label: 'В черновик' }, { to: 'Cancelled', label: 'Отменить' }],
  InProgress: [{ to: 'Completed', label: 'Выполнена' }, { to: 'Published', label: 'Не начата' }, { to: 'Cancelled', label: 'Отменить' }],
  Completed: [{ to: 'InProgress', label: 'Открыть снова' }],
  Cancelled: [{ to: 'Draft', label: 'Восстановить' }],
};

export const NEED_LOOK: Record<NeedStatus, Look> = {
  Needed: { label: 'Нужно', tone: 'error' },
  Partial: { label: 'Частично', tone: 'pending' },
  Fulfilled: { label: 'Обеспечено', tone: 'success' },
};

export const HELP_LOOK: Record<HelpRequestStatus, Look> = {
  New: { label: 'Новая', tone: 'pending' },
  Accepted: { label: 'Принята', tone: 'brand' },
  InProgress: { label: 'Выполняется', tone: 'brand' },
  Completed: { label: 'Выполнена', tone: 'success' },
  Rejected: { label: 'Отклонена', tone: 'error' },
  Cancelled: { label: 'Отменена', tone: 'neutral' },
  Ignored: { label: 'Закрыта без ответа', tone: 'draft' },
};

export const HELP_CATEGORIES: Record<HelpCategory, string> = {
  Household: 'Помощь по дому',
  Food: 'Продукты и вещи',
  Medicine: 'Лекарства и сопровождение',
  Transport: 'Транспорт и доставка',
  Social: 'Общение и поддержка',
  Ecology: 'Уборка и благоустройство',
  Other: 'Другое',
};

/** Подсказки направлений: поле свободное, список только ускоряет ввод и держит названия одинаковыми. */
export const DIRECTIONS = ['Экология', 'Социальная помощь', 'Организация мероприятия', 'Медиа и фото', 'Логистика', 'Работа с детьми', 'Медицина'];

/** Подсказки для полей «Город» и «Район»: поля свободные, список только ускоряет ввод. */
export const CITIES = ['Тирасполь', 'Бендеры', 'Рыбница', 'Дубоссары', 'Слободзея', 'Григориополь', 'Каменка', 'Днестровск'];
export const DISTRICTS = ['Тирасполь', 'Бендеры', 'Слободзейский район', 'Григориопольский район', 'Дубоссарский район', 'Рыбницкий район', 'Каменский район'];

/** «Тирасполь, Слободзейский район» — для карточки задачи или команды; пустая строка, если места нет. */
export const placeOf = (x: { city?: string | null; district?: string | null }) =>
  [x.city, x.district].map(v => v?.trim()).filter((v, i, a) => v && a.indexOf(v) === i).join(', ');

export const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

export const formatDate = (iso: string) => new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });

/** ISO с сервера → значение поля datetime-local по времени Тирасполя, и обратно. */
export const toLocalInput = (iso: string | null): string => toDatetimeLocal(iso);
export const fromLocalInput = (value: string): string | null => fromDatetimeLocal(value);

/**
 * Начало и окончание задачи: каждое необязательно, начало не позже окончания, оба — в пределах мероприятия
 * (то же правило проверяет сервер). Null — ошибок нет.
 */
export function taskDatesError(event: { startsAt: string; endsAt: string }, startsAt: string | null, dueAt: string | null): string | null {
  const t = (iso: string) => new Date(iso).getTime();
  if (startsAt && dueAt && t(startsAt) > t(dueAt)) return 'Начало задачи не может быть позже её окончания.';
  const range = `с ${formatDateTime(event.startsAt)} до ${formatDateTime(event.endsAt)}`;
  if (startsAt && (t(startsAt) < t(event.startsAt) || t(startsAt) > t(event.endsAt))) return `Начало задачи должно быть в пределах мероприятия: ${range}.`;
  if (dueAt && (t(dueAt) < t(event.startsAt) || t(dueAt) > t(event.endsAt))) return `Окончание задачи должно быть в пределах мероприятия: ${range}.`;
  return null;
}
