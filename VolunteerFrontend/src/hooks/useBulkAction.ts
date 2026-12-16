import { useState } from 'react';
import { runBulk, type BulkList } from '../api/bulk';
import { plural } from '../components/ui/BulkSelect';
import { useConfirm } from '../components/ui/ConfirmDialog';
import { useNotification } from '../context/NotificationContext';
import { adminErrorMessage, plainReason } from '../utils/adminErrors';
import type { Selection } from './useSelection';

export interface BulkRequest {
  action: string;
  /** Заголовок подтверждения, например «Удалить мероприятия?». */
  title: string;
  /** Что произойдёт с каждой записью — одной фразой. */
  message: string;
  confirmLabel: string;
  danger?: boolean;
  /** Итог без пропусков: «Удалено: 5». */
  doneLabel: string;
  /**
   * Сколько выбранных записей подходит под действие, если это известно (по статусам). Остальные не изменятся —
   * подтверждение так и говорит: «Остальные N выбранных записей останутся без изменений».
   */
  eligible?: number;
  /** Начало подтверждения вместо «Выбрано: N записей.», например «Вы собираетесь завершить 20 опубликованных мероприятий.» */
  intro?: string;
  /**
   * Отбор перед отправкой: записи, которые заведомо не подходят (по уже известному статусу), не отправляются.
   * Сервер всё равно проверяет актуальный статус каждой записи сам.
   */
  pick?: (id: string) => boolean;
}

const NOUN: [string, string, string] = ['запись', 'записи', 'записей'];

/**
 * Запуск массового действия: подтверждение с числом записей, сбор id (для «всех результатов» — с сервера, без
 * снятых вручную), отправка порциями, итог с пропущенными и их причиной, выход из режима выбора и обновление списка.
 */
export function useBulkAction(list: BulkList, selection: Selection, source: { fetchAllIds: () => Promise<string[]>; reload: () => void }) {
  const confirm = useConfirm();
  const { notify } = useNotification();
  const [busy, setBusy] = useState<string | null>(null);

  const run = async (req: BulkRequest) => {
    if (busy || selection.count === 0) return;
    const n = selection.count;
    if (req.eligible === 0) { notify('Среди выбранных нет записей, к которым подходит это действие', 'error'); return; }
    const scope = req.intro ?? (selection.allMatching ? `Все результаты текущего фильтра: ${n} ${plural(n, NOUN)}.` : `Выбрано: ${n} ${plural(n, NOUN)}.`);
    const rest = req.eligible !== undefined && req.eligible < n
      ? ` Остальные ${n - req.eligible} ${plural(n - req.eligible, ['выбранная запись останется', 'выбранные записи останутся', 'выбранных записей останутся'])} без изменений.`
      : '';
    if (!(await confirm({ title: req.title, message: `${scope}${rest} ${req.message}`, confirmLabel: req.confirmLabel, danger: req.danger ?? false }))) return;

    setBusy('Подготовка…');
    try {
      let ids = selection.ids;
      if (selection.allMatching) {
        const excluded = new Set(selection.excluded);
        ids = (await source.fetchAllIds()).filter(id => !excluded.has(id));
      }
      const chosen = ids.length;
      if (req.pick) ids = ids.filter(req.pick);
      const untouched = chosen - ids.length;
      if (ids.length === 0) { notify('Среди выбранных нет записей, к которым подходит это действие', 'error'); return; }
      const res = await runBulk(list, req.action, ids, handled => setBusy(`${handled} из ${ids.length}`));
      if (res.skipped === 0) notify(untouched > 0 ? `${req.doneLabel}: ${res.done}. Остальные ${untouched} не подходили и не изменены.` : `${req.doneLabel}: ${res.done}`);
      else {
        const why = res.reasons[0] ? ` Например: ${plainReason(res.reasons[0].reason)}` : '';
        notify(`Готово: ${res.done}, пропущено: ${res.skipped + untouched} — к ним это действие не подходит.${why}`, res.done > 0 ? 'info' : 'error');
      }
      selection.exitSelectionMode();
    } catch (e) {
      console.error('Bulk action failed:', e);
      notify(e instanceof Error && !('isAxiosError' in e) ? e.message : adminErrorMessage(e, 'Не удалось выполнить действие'), 'error');
    } finally {
      setBusy(null);
      source.reload();
    }
  };

  return { run, busy };
}
