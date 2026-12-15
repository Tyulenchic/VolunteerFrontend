import { fromDatetimeLocal, toDatetimeLocal } from './datetimeLocal';
import type { Tone } from '../components/ui/StatusBadge';
import type { AssignmentStatus, HelpCategory, HelpRequestStatus, NeedStatus, TaskStatus } from '../types/coordination';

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

export const formatHours = (value: number) => `${value.toLocaleString('ru-RU', { maximumFractionDigits: 2 })} ч`;

export const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

export const formatDate = (iso: string) => new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });

/** «2,5» и «2.5» — одно и то же число часов; всё остальное — не число. */
export function parseHours(text: string): number | null {
  const value = Number(text.trim().replace(',', '.'));
  return text.trim() !== '' && Number.isFinite(value) && value > 0 && value <= 200 ? value : null;
}

/** ISO с сервера → значение поля datetime-local по времени Тирасполя, и обратно. */
export const toLocalInput = (iso: string | null): string => toDatetimeLocal(iso);
export const fromLocalInput = (value: string): string | null => fromDatetimeLocal(value);
