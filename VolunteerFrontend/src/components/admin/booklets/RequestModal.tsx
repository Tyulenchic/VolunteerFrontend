import { useEffect, useState } from 'react';
import { bookletAdminApi } from '../../../api/booklet';
import type { BookletRequestDetailsDto } from '../../../types/booklet';
import { adminErrorMessage } from '../../../utils/adminErrors';
import { useNotification } from '../../../context/NotificationContext';
import { useCloseGuard } from '../../../hooks/useCloseGuard';
import { Modal } from '../../Modal';
import { useAuthBlobUrl } from '../../SecureImage';
import { FormError } from '../../ui/FormError';
import { Button } from '../../ui/Button';
import { ErrorState } from '../../ui/PageStates';
import { ListSkeleton } from '../../ui/Skeleton';
import { useAuth } from '../../../context/AuthContext';
import { todayIso } from '../../../utils/todayIso';
import { BookletAccountCard } from './BookletAccountCard';
import { BookletNumberField, numberLabel, useBookletNumberCheck } from './BookletNumberField';

const date = (iso: string | null) => (iso ? new Date(iso).toLocaleString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');

/**
 * Заявка волонтёра на бумажную книжку: заполненная форма, предупреждения о двойниках и решение. Номер сразу
 * подставлен значением: V- и числовой ID аккаунта (у людей со старого сайта — их прежний ID). Его можно исправить:
 * вписываются только цифры, а занятый чужой книжкой номер помечается предупреждением, и выдать его нельзя.
 */
export function RequestModal({ requestId, onClose, onDone }: { requestId: string; onClose: () => void; onDone: () => void }) {
  const { notify } = useNotification();
  const [item, setItem] = useState<BookletRequestDetailsDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [number, setNumber] = useState('');
  const [issuedAt, setIssuedAt] = useState(todayIso);
  const [note, setNote] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const [busy, setBusy] = useState(false);
  const photo = useAuthBlobUrl(item?.photoUrl);
  const { user: admin } = useAuth();
  const check = useBookletNumberCheck(number);
  const adminName = admin ? ([admin.lastName, admin.firstName].filter(Boolean).join(' ') || admin.email) : null;

  useEffect(() => {
    let alive = true;
    bookletAdminApi.request(requestId)
      .then(r => {
        if (!alive) return;
        setItem(r);
        if (r.status === 'Pending') setNumber(String(r.suggestedNumber));
      })
      .catch(e => { if (alive) setError(adminErrorMessage(e, 'Не удалось загрузить заявку.')); });
    return () => { alive = false; };
  }, [requestId]);

  const run = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setError(null);
    try { await action(); notify(done); onDone(); }
    catch (e) { setError(adminErrorMessage(e, 'Не удалось выполнить действие.')); }
    finally { setBusy(false); }
  };

  const pending = item?.status === 'Pending';
  const requestClose = useCloseGuard(() => pending && (note.trim() !== '' || number !== String(item?.suggestedNumber)), onClose, busy);

  return (
    <Modal isOpen onClose={requestClose} title="Заявка на добровольческую книжку" maxWidth="max-w-2xl">
      {!item && !error ? <ListSkeleton /> : !item ? <ErrorState message={error ?? ''} /> : (
        <div className="space-y-5 text-sm">
          <div className="flex gap-4">
            {photo && <img src={photo} alt="Фото из заявки" className="w-28 aspect-[3/4] object-cover rounded-lg border border-line" />}
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
              <dt className="text-ink-400">ФИО</dt><dd className="text-ink-900 font-medium">{item.lastName} {item.firstName} {item.middleName ?? ''}</dd>
              <dt className="text-ink-400">Год рождения</dt><dd>{item.birthYear}</dd>
              <dt className="text-ink-400">Телефон</dt><dd><a href={`tel:${item.phone}`} className="text-brand-600 hover:underline">{item.phone}</a></dd>
              <dt className="text-ink-400">Аккаунт</dt><dd>{item.accountEmail}</dd>
              <dt className="text-ink-400">Подана</dt><dd>{date(item.createdAt)}</dd>
              {item.comment && (<><dt className="text-ink-400">Комментарий</dt><dd className="whitespace-pre-line">{item.comment}</dd></>)}
              {!pending && (<><dt className="text-ink-400">Решение</dt><dd>{item.status === 'Issued' ? `Выдана ${item.bookletLabel ?? ''}` : `Отклонена${item.adminNote ? `: ${item.adminNote}` : ''}`} ({date(item.handledAt)})</dd></>)}
            </dl>
          </div>

          {item.account
            ? <BookletAccountCard account={item.account} />
            : item.userId && (
              <p className="meta">ID пользователя: <code className="rounded bg-surface-3 px-1.5 py-0.5">{item.userId}</code></p>
            )}

          {item.sameBooklets.length > 0 && (
            <div role="alert" className="p-3 rounded-lg border border-warning-200 bg-warning-50 text-warning-700">
              У человека с такими именем и годом рождения уже есть книжка: {item.sameBooklets.map(b => b.label).join(', ')}. На человека приходится одна книжка: проверьте, не дубль ли это, и передайте её на нужный аккаунт на странице «Дубли».
            </div>
          )}
          {item.sameAccounts.length > 1 && (
            <div className="p-3 rounded-lg border border-line bg-surface-2 text-ink-500">
              Похожие аккаунты: {item.sameAccounts.map(a => a.email).join(', ')}.
            </div>
          )}

          {pending && !rejecting && (
            <div className="grid sm:grid-cols-2 gap-3">
              <BookletNumberField value={number} onChange={setNumber} check={check}
                hint={item.account?.userNumber != null && item.account.suggestedFree
                  ? `Подставлен номер по ID ${item.account.userNumber}. Его можно исправить.`
                  : item.account?.userNumber != null
                    ? `Номер по ID ${item.account.userNumber} занят книжкой другого человека, подставлен следующий свободный.`
                    : 'Подставлен следующий свободный номер.'} />
              <label className="block text-ink-500">Дата выдачи
                <input type="date" value={issuedAt} onChange={e => setIssuedAt(e.target.value)} className="mt-1 w-full px-3 py-2 text-sm" />
                <span className="block text-xs text-ink-400 mt-1">Можно оставить пустой и вписать при выдаче.</span>
              </label>
            </div>
          )}
          {pending && !rejecting && adminName && (
            <p className="rounded-lg bg-surface-2 px-3 py-2 text-xs text-ink-500">
              Книжку заполняет и выдаёт: <strong className="text-ink-900">{adminName}</strong>. Это сохранится в карточке книжки и в журнале действий.
            </p>
          )}
          {pending && rejecting && (
            <label className="block text-ink-500">Причина (её увидит волонтёр)
              <textarea value={note} onChange={e => setNote(e.target.value)} rows={2} maxLength={1000} className="mt-1 w-full px-3 py-2 text-sm" />
            </label>
          )}

          <FormError>{error}</FormError>

          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onClick={requestClose} disabled={busy}>Закрыть</Button>
            {pending && !rejecting && <Button variant="danger" onClick={() => setRejecting(true)} disabled={busy}>Отклонить…</Button>}
            {pending && rejecting && <Button variant="secondary" onClick={() => setRejecting(false)} disabled={busy}>Назад</Button>}
            {pending && rejecting && <Button variant="danger" loading={busy} onClick={() => void run(() => bookletAdminApi.reject(item.id, note.trim()), 'Заявка отклонена')}>Отклонить заявку</Button>}
            {pending && !rejecting && <Button loading={busy} disabled={check.status === 'taken' || check.status === 'invalid'} onClick={() => void run(() => bookletAdminApi.issue(item.id, numberLabel(number), issuedAt || null), 'Книжка выдана')}>Выдать книжку</Button>}
          </div>
        </div>
      )}
    </Modal>
  );
}
