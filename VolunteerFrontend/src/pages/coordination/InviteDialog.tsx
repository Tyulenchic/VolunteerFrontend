import { useCallback, useEffect, useRef, useState } from 'react';
import { invitationsApi, type CandidateState, type InviteCandidate } from '../../api/invitations';
import { useCloseGuard } from '../../hooks/useCloseGuard';
import { Modal } from '../../components/Modal';
import { Button } from '../../components/ui/Button';
import { useNotification } from '../../context/NotificationContext';
import { adminErrorMessage } from '../../utils/adminErrors';

export const INVITE_PAGE = 30;
const MAX_AT_ONCE = 200;
const STATE_LABEL: Record<Exclude<CandidateState, null>, string> = {
  participant: 'уже участник', pending: 'заявка ждёт решения', invited: 'приглашение отправлено', declined: 'отклонил(а) приглашение',
};

/**
 * Приглашение людей на мероприятие: поиск, галочки, подгрузка по 30 при прокрутке. Организатор видит участников
 * своей организации, администратор — всех. Участникам и уже приглашённым галочку поставить нельзя.
 */
export function InviteDialog({ eventId, eventTitle, isAdmin, onClose }: { eventId: string; eventTitle: string; isAdmin: boolean; onClose: () => void }) {
  const { notify } = useNotification();
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<InviteCandidate[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [sending, setSending] = useState(false);
  const request = useRef(0);
  const requestClose = useCloseGuard(() => selected.size > 0, onClose, sending);

  const load = useCallback(async (query: string, skip: number) => {
    const id = ++request.current;
    setLoading(true);
    try {
      const page = await invitationsApi.candidates(eventId, { search: query.trim() || undefined, skip, take: INVITE_PAGE });
      if (id !== request.current) return;
      setItems(prev => (skip === 0 ? page.items : [...prev, ...page.items]));
      setTotal(page.totalCount);
      setError(null);
    } catch (err) {
      if (id === request.current) setError(adminErrorMessage(err, 'Не удалось загрузить список людей.'));
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, [eventId]);

  useEffect(() => {
    const t = setTimeout(() => { void load(search, 0); }, 300);
    return () => clearTimeout(t);
  }, [search, load]);

  const more = items.length < total;
  const onScroll = (e: React.UIEvent<HTMLUListElement>) => {
    const el = e.currentTarget;
    if (more && !loading && el.scrollTop + el.clientHeight >= el.scrollHeight - 80) void load(search, items.length);
  };
  const toggle = (id: string) => setSelected(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else if (next.size < MAX_AT_ONCE) next.add(id);
    return next;
  });
  const free = items.filter(i => i.state === null || i.state === 'declined');
  const allShown = free.length > 0 && free.every(i => selected.has(i.id));

  const send = async () => {
    setSending(true);
    try {
      const invited = await invitationsApi.invite(eventId, [...selected]);
      notify(invited > 0 ? `Приглашений отправлено: ${invited}` : 'Все выбранные уже приглашены или участвуют', invited > 0 ? 'success' : 'info');
      onClose();
    } catch (err) {
      notify(adminErrorMessage(err, 'Не удалось отправить приглашения.'), 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal isOpen onClose={requestClose} title={`Пригласить на «${eventTitle}»`} maxWidth="max-w-xl">
      <div className="space-y-3">
        <p className="meta">
          {isAdmin ? 'Вы видите всех пользователей.' : 'Вы видите участников вашей организации.'} Человек получит уведомление со ссылкой:
          примет приглашение — сразу станет участником и сам выберет задачи.
        </p>
        <input type="search" aria-label="Поиск по имени или почте" placeholder="Поиск по имени или почте" className="w-full px-3 py-2 text-sm"
          value={search} onChange={e => setSearch(e.target.value)} />
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={allShown} disabled={free.length === 0}
              onChange={() => setSelected(prev => {
                const next = new Set(prev);
                if (allShown) free.forEach(i => next.delete(i.id)); else free.slice(0, MAX_AT_ONCE - next.size).forEach(i => next.add(i.id));
                return next;
              })} />
            Выбрать всех показанных
          </label>
          <span className="meta">Найдено: {total} · выбрано: {selected.size}</span>
        </div>
        {error && <p role="alert" className="text-sm text-danger-700">{error}</p>}
        <ul aria-label="Кого пригласить" className="max-h-80 overflow-y-auto divide-y divide-line rounded-panel border border-line" onScroll={onScroll}>
          {items.map(c => {
            const locked = c.state !== null && c.state !== 'declined';
            return (
              <li key={c.id}>
                <label className={`flex items-center gap-3 px-3 py-2 ${locked ? 'opacity-60' : 'cursor-pointer'}`}>
                  <input type="checkbox" disabled={locked} checked={selected.has(c.id)} onChange={() => toggle(c.id)} />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-ink-900">{c.name}</span>
                    <span className="meta block truncate">{c.email}{c.state && ` · ${STATE_LABEL[c.state]}`}</span>
                  </span>
                </label>
              </li>
            );
          })}
          {!loading && items.length === 0 && !error && <li className="px-3 py-4 meta">Никого не нашлось.</li>}
          {loading && <li className="px-3 py-2 meta" role="status">Загрузка…</li>}
          {more && !loading && <li className="px-3 py-2"><Button size="sm" variant="ghost" onClick={() => void load(search, items.length)}>Показать ещё</Button></li>}
        </ul>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={requestClose}>Отмена</Button>
          <Button onClick={send} loading={sending} disabled={selected.size === 0}>Пригласить{selected.size > 0 ? ` (${selected.size})` : ''}</Button>
        </div>
      </div>
    </Modal>
  );
}
