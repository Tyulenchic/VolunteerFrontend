import { useRef, useState } from 'react';
import { useConfirm } from '../components/ui/ConfirmDialog';

/** Отличаются ли значения формы от тех, с которыми она открылась. Файлы передавайте признаком: `!!photo`. */
export function useFormDirty(values: unknown): boolean {
  const now = JSON.stringify(values);
  const [initial] = useState(now);
  return now !== initial;
}

/**
 * Закрытие формы без потери набранного: Esc, крестик, нажатие мимо окна и «Отмена» сначала спрашивают, если есть
 * несохранённое; нетронутая форма закрывается сразу. Пока идёт сохранение (`busy`), форма не закрывается: иначе при
 * отказе сервера текст пропал бы. После успешного сохранения вызывайте `close` напрямую, а не результат хука.
 */
export function useCloseGuard(isDirty: () => boolean, close: () => void, busy = false): () => void {
  const confirm = useConfirm();
  const asking = useRef(false);

  const ask = async () => {
    asking.current = true;
    try {
      if (await confirm({ title: 'Закрыть без сохранения?', message: 'Введённые данные не сохранены и пропадут.', confirmLabel: 'Закрыть без сохранения' })) close();
    } finally { asking.current = false; }
  };

  return () => {
    if (busy || asking.current) return;
    if (isDirty()) void ask();
    else close();
  };
}
