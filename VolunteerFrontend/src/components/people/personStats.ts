import { earnedAchievements } from '../profile/achievements';
import type { PublicUserDto } from '../../types/user';

/** Цифры карточки в списке людей. null — владелец скрыл раздел (или профиль закрыт), цифру не показываем. */
export interface PersonStats {
  events: number | null;
  orgs: number | null;
  achievements: number | null;
}

/**
 * Цифры для карточки: мероприятия с подтверждённым участием, организации и достижения — ровно те, что видны в профиле.
 * Список людей отдаёт мероприятия (с категориями) и организации сразу, поэтому лишних запросов нет.
 */
export function personStats(u: PublicUserDto): PersonStats {
  if (u.isClosed) return { events: null, orgs: null, achievements: null };
  const events = u.events ?? null;
  const orgs = u.organizations ?? null;
  return {
    events: events ? events.length : null,
    orgs: orgs ? orgs.length : null,
    // Достижения — те же, что во вкладке профиля; без открытых мероприятий их не посчитать честно.
    achievements: events ? earnedAchievements({ events, orgs: orgs ?? [] }) : null,
  };
}
