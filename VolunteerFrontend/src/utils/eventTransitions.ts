import type { AdminEventListDto } from '../types/admin';

export type EventStatus = AdminEventListDto['status'];
export type EventAction = 'publish' | 'complete' | 'cancel' | 'unpublish' | 'archive' | 'restore' | 'delete';

/**
 * Допустимые переходы статусов мероприятия — та же матрица, что на сервере (EventStatus::allowedActions):
 * сервер проверяет каждый переход сам, здесь она только решает, какие кнопки показать.
 *
 *  Черновик     → опубликовать
 *  Опубликовано → завершить, отменить, вернуть в черновик
 *  Завершено    → в архив
 *  Отменено     → в архив
 *  Архив        → восстановить (в статус до архива)
 *
 * Удаление — не переход: как и раньше, можно всё, кроме опубликованного.
 */
const TRANSITIONS: Record<EventStatus, EventAction[]> = {
  Draft: ['publish'],
  Published: ['complete', 'cancel', 'unpublish'],
  Completed: ['archive'],
  Cancelled: ['archive'],
  Archived: ['restore'],
};

export const EVENT_STATUSES: EventStatus[] = ['Draft', 'Published', 'Completed', 'Cancelled', 'Archived'];

export function eventAllows(status: EventStatus, action: EventAction): boolean {
  if (action === 'delete') return status !== 'Published';
  return TRANSITIONS[status]?.includes(action) ?? false;
}

export type StatusCounts = Partial<Record<EventStatus, number>>;

/** Сколько записей из состава выделения подходит под действие. */
export function eligibleCount(counts: StatusCounts, action: EventAction): number {
  return EVENT_STATUSES.reduce((sum, s) => sum + (eventAllows(s, action) ? counts[s] ?? 0 : 0), 0);
}
