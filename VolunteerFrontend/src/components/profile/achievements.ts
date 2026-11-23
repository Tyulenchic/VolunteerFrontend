import type { IconName } from '../afisha/VolIcon';
import type { OrganizationSummary } from '../../types/organization';
import type { ProfileEventDto } from '../../types/user';

export interface AchievementCtx { events: ProfileEventDto[]; orgs: OrganizationSummary[] }

export interface Achievement {
  key: string;
  title: string;
  hint: string;
  icon: IconName;
  /** Цвет значка, когда достижение получено. */
  tone: string;
  progress: (c: AchievementCtx) => { value: number; goal: number };
}

const byCategory = (c: AchievementCtx, ...cats: string[]) => c.events.filter(e => e.category && cats.includes(e.category)).length;

/**
 * Достижения считаются на клиенте из того, что уже есть в профиле: подтверждённые мероприятия, их категории,
 * организации. Отдельной таблицы на сервере не нужно; если позже появятся «ручные» награды —
 * их можно будет добавить в этот же список.
 */
export const ACHIEVEMENTS: Achievement[] = [
  { key: 'first', title: 'Первый шаг', hint: 'Первое мероприятие', icon: 'handheart', tone: 'bg-gradient-to-br from-sky-400 to-blue-600',
    progress: c => ({ value: c.events.length, goal: 1 }) },
  { key: 'five', title: 'Пять добрых дел', hint: '5 мероприятий', icon: 'star', tone: 'bg-gradient-to-br from-amber-300 to-orange-500',
    progress: c => ({ value: c.events.length, goal: 5 }) },
  { key: 'ten', title: 'Десятка', hint: '10 мероприятий', icon: 'award', tone: 'bg-gradient-to-br from-violet-400 to-indigo-600',
    progress: c => ({ value: c.events.length, goal: 10 }) },
  { key: 'twenty', title: 'Двадцать добрых дел', hint: '20 мероприятий', icon: 'heart', tone: 'bg-gradient-to-br from-cyan-400 to-teal-600',
    progress: c => ({ value: c.events.length, goal: 20 }) },
  { key: 'team', title: 'В команде', hint: 'Участник организации', icon: 'users', tone: 'bg-gradient-to-br from-blue-400 to-primary',
    progress: c => ({ value: c.orgs.length, goal: 1 }) },
  { key: 'nature', title: 'Друг природы', hint: 'Экологическое мероприятие', icon: 'leaf', tone: 'bg-gradient-to-br from-lime-400 to-emerald-600',
    progress: c => ({ value: byCategory(c, 'Ecological'), goal: 1 }) },
  { key: 'memory', title: 'Хранитель памяти', hint: 'Патриотическое или для ветеранов', icon: 'flag', tone: 'bg-gradient-to-br from-rose-400 to-red-600',
    progress: c => ({ value: byCategory(c, 'Patriotic', 'Veterans'), goal: 1 }) },
  { key: 'versatile', title: 'Мастер на все руки', hint: '3 разных направления', icon: 'palette', tone: 'bg-gradient-to-br from-fuchsia-400 to-pink-600',
    progress: c => ({ value: new Set(c.events.map(e => e.category).filter(Boolean)).size, goal: 3 }) },
];

/** Сколько достижений получено — одна цифра для шапки профиля и карточек в списках людей. */
export const earnedAchievements = (c: AchievementCtx) => ACHIEVEMENTS.filter(a => { const p = a.progress(c); return p.value >= p.goal; }).length;
