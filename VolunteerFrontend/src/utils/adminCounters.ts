import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { adminApi, type AdminNavCounters } from '../api/admin';
import { ADMIN_COUNTERS_CHANGED, announceAdminCountersChanged } from './adminCountersEvent';

const POLL_MS = 60_000;

/** Страница обращений сообщает меню, что прочитанное изменилось. Оставлено под прежним именем для её кода. */
export const announceFeedbackRead = announceAdminCountersChanged;

/**
 * Числа у пунктов меню админки (GET /api/admin/nav-counters). Сервер отдаёт только разделы, открытые этому
 * администратору. Обновляются раз в минуту, при возвращении на вкладку и сразу после любого изменения через API.
 * Без `enabled` (кабинет организатора) запросов нет.
 */
export function useAdminNavCounters(enabled: boolean): AdminNavCounters {
  const [counters, setCounters] = useState<AdminNavCounters>({});
  const refresh = useCallback(async () => {
    try { setCounters(await adminApi.getNavCounters()); }
    catch { /* числа необязательны: при сбое остаются прежние */ }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
    const timer = window.setInterval(() => void refresh(), POLL_MS);
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
    window.addEventListener(ADMIN_COUNTERS_CHANGED, refresh);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(ADMIN_COUNTERS_CHANGED, refresh);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled, refresh]);

  return enabled ? counters : {};
}

/**
 * Те же числа, что у пунктов меню, для страниц внутри админки (например, счётчики на вкладках модерации).
 * Значение кладёт AdminLayout, поэтому числа на странице и в меню всегда совпадают и обновляются одновременно.
 */
export const AdminNavCountersContext = createContext<AdminNavCounters>({});
export const useAdminCounters = () => useContext(AdminNavCountersContext);

export type NavBadgeTone = 'action' | 'warn' | 'muted';
export interface NavBadge { count: number; tone: NavBadgeTone; label: string }

const plural = (n: number, one: string, few: string, many: string) => {
  const m10 = n % 10, m100 = n % 100;
  return m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many;
};

/**
 * Какие числа показать у пункта меню. Синие — ждут решения, жёлтые — требуют проверки, серые — просто напоминание
 * (черновики). Нули не показываются.
 */
export function navBadges(to: string, c: AdminNavCounters): NavBadge[] {
  const list: NavBadge[] = [];
  const add = (count: number | undefined, tone: NavBadgeTone, label: string) => { if (count && count > 0) list.push({ count, tone, label }); };
  switch (to) {
    case '/admin/events':
      add(c.events?.completed, 'warn', `${c.events?.completed} ${plural(c.events?.completed ?? 0, 'мероприятие закончилось', 'мероприятия закончились', 'мероприятий закончились')}: отметьте, кто пришёл, и отправьте в архив`);
      add(c.events?.drafts, 'muted', `${c.events?.drafts} ${plural(c.events?.drafts ?? 0, 'черновик ждёт', 'черновика ждут', 'черновиков ждут')} публикации`);
      break;
    case '/admin/help-requests':
      add(c.helpRequests?.new, 'action', `${c.helpRequests?.new} ${plural(c.helpRequests?.new ?? 0, 'новая заявка на помощь ждёт', 'новые заявки на помощь ждут', 'новых заявок на помощь ждут')} решения`);
      break;
    case '/admin/coordination':
      add(c.coordination?.reviews, 'action', `${c.coordination?.reviews} ${plural(c.coordination?.reviews ?? 0, 'задача сдана', 'задачи сданы', 'задач сданы')} и ${plural(c.coordination?.reviews ?? 0, 'ждёт', 'ждут', 'ждут')} проверки`);
      break;
    case '/admin/participations':
      add(c.participations?.pending, 'action', `${c.participations?.pending} ${plural(c.participations?.pending ?? 0, 'заявка ждёт', 'заявки ждут', 'заявок ждут')} решения`);
      break;
    case '/admin/news':
      add(c.news?.drafts, 'muted', `${c.news?.drafts} ${plural(c.news?.drafts ?? 0, 'черновик новости', 'черновика новостей', 'черновиков новостей')}`);
      break;
    case '/admin/moderation': {
      const avatars = c.moderation?.avatars ?? 0, covers = c.moderation?.covers ?? 0, reports = c.moderation?.reports ?? 0;
      add(avatars + covers + reports, 'action', `На модерации: аватаров ${avatars}, обложек ${covers}, жалоб ${reports}`);
      break;
    }
    case '/admin/booklets':
      add(c.booklets?.pending, 'action', `Заявки на книжку без решения: ${c.booklets?.pending}`);
      add(c.booklets?.scans, 'warn', `Сканы бумажных книжек ждут проверки: ${c.booklets?.scans}`);
      break;
    case '/admin/feedback':
      add(c.feedback?.unread, 'action', `Непрочитанных обращений: ${c.feedback?.unread}`);
      break;
  }
  return list;
}
