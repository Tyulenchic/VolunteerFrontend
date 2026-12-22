import type { MouseEvent } from 'react';
import { useLocation, useNavigate, type Location } from 'react-router-dom';

/**
 * Возврат из карточки (новости, мероприятия…) к тому самому списку, из которого её открыли.
 *
 * Состояние списка (страница, поиск, фильтры, вид) хранится в адресе списка, поэтому браузерная «Назад» уже
 * возвращает к нему. Кнопки «← К списку» в карточке ведут себя так же: шаг назад по истории, без новой записи,
 * с восстановлением прокрутки. Если карточку открыли напрямую (по ссылке, из закладки) — ведут на безопасный список.
 */
export interface ListReturnState { from?: string }

/** state для ссылки из списка в карточку: адрес списка вместе с его параметрами. */
export const fromList = (location: Pick<Location, 'pathname' | 'search'>): ListReturnState => ({ from: location.pathname + location.search });

const cameFrom = (state: unknown): string | null => {
  const from = (state as ListReturnState | null)?.from;
  return typeof from === 'string' && from.startsWith('/') ? from : null;
};

export function useBackToList(fallback: string) {
  const location = useLocation();
  const navigate = useNavigate();
  const from = cameFrom(location.state);
  // idx — номер записи в истории этого приложения: > 0 значит, что шаг назад останется внутри сайта.
  const canStepBack = () => from !== null && ((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0;
  return {
    to: from ?? fallback,
    onClick: (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (!canStepBack()) return;
      e.preventDefault();
      navigate(-1);
    },
  };
}
