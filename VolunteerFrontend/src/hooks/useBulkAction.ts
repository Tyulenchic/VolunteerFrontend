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
    const scope = selection.allMatching ? `Все результаты текущего фильтра: ${n} ${plural(n, NOUN)}.` : `Выбрано: ${n} ${plural(n, NOUN)}.`;
    if (!(await confirm({ title: req.title, message: `${scope} ${req.message}`, confirmLabel: req.confirmLabel, danger: req.danger ?? false }))) return;

    setBusy('Подготовка…');
    try {
      let ids = selection.ids;
      if (selection.allMatching) {
        const excluded = new Set(selection.excluded);
        ids = (await source.fetchAllIds()).filter(id => !excluded.has(id));
      }
      if (ids.length === 0) { notify('Нет записей для действия', 'error'); return; }
      const res = await runBulk(list, req.action, ids, handled => setBusy(`${handled} из ${ids.length}`));
      if (res.skipped === 0) notify(`${req.doneLabel}: ${res.done}`);
      else {
        const why = res.reasons[0] ? ` Например: ${plainReason(res.reasons[0].reason)}` : '';
        notify(`Готово: ${res.done}, пропущено: ${res.skipped} — к ним это действие не подходит.${why}`, res.done > 0 ? 'info' : 'error');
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
