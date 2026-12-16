import { siteDayKey } from './siteTime';

/** Сегодняшняя дата по Тирасполю в виде ГГГГ-ММ-ДД: так её понимает <input type="date">. */
export function todayIso(now: Date = new Date()): string {
  return siteDayKey(now);
}
