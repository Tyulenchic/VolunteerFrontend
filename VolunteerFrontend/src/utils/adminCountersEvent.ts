/** Событие «числа в меню админки могли измениться». Отдельный модуль без зависимостей, чтобы его мог звать api/client. */
export const ADMIN_COUNTERS_CHANGED = 'admin-counters-changed';

let pending: number | undefined;

/**
 * Просит меню перечитать числа. Несколько вызовов подряд (массовое одобрение, «прочитать все») сливаются в один запрос.
 */
export function announceAdminCountersChanged(): void {
  if (typeof window === 'undefined') return;
  window.clearTimeout(pending);
  pending = window.setTimeout(() => {
    // Таймер может сработать, когда окна уже нет (тестовый jsdom убран после последнего теста файла).
    if (typeof window === 'undefined') return;
    window.dispatchEvent(new Event(ADMIN_COUNTERS_CHANGED));
  }, 300);
}
