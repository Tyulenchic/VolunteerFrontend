import { useEffect, useState } from 'react';
import { bookletAdminApi } from '../../../api/booklet';
import type { BookletDetailsDto } from '../../../types/booklet';
import { adminErrorMessage } from '../../../utils/adminErrors';
import { useAuth } from '../../../context/AuthContext';
import { useNotification } from '../../../context/NotificationContext';
import { useCloseGuard } from '../../../hooks/useCloseGuard';
import { Modal } from '../../Modal';
import { useAuthBlobUrl } from '../../SecureImage';
import { FormError } from '../../ui/FormError';
import { Button } from '../../ui/Button';
import { ErrorState } from '../../ui/PageStates';
import { ListSkeleton } from '../../ui/Skeleton';
import { BookletScanGallery } from '../../profile/BookletScans';
import { todayIso } from '../../../utils/todayIso';
import { BookletNumberField, numberLabel, useBookletNumberCheck } from './BookletNumberField';

/**
 * Одна книжка: данные, номер (меняет только системный администратор) и аккаунт, к которому она привязана.
 */
export function BookletModal({ bookletId, onClose, onChanged }: { bookletId: string; onClose: () => void; onChanged: () => void }) {
  const { isSystemAdmin } = useAuth();
  const { notify } = useNotification();
  const [item, setItem] = useState<BookletDetailsDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  // У окна несколько кнопок: причина отказа показывается у той, которую нажали.
  const [errorAt, setErrorAt] = useState<'data' | 'number' | 'release' | 'account'>('data');
  const [busy, setBusy] = useState(false);
  const [lastName, setLastName] = useState('');
  const [firstName, setFirstName] = useState('');
  const [middleName, setMiddleName] = useState('');
  const [birthYear, setBirthYear] = useState('');
  const [issuedAt, setIssuedAt] = useState('');
  const [number, setNumber] = useState('');
  const [accountId, setAccountId] = useState('');
  const photo = useAuthBlobUrl(item?.photoUrl);
  const check = useBookletNumberCheck(number, item?.id);

  const fill = (b: BookletDetailsDto) => {
    setItem(b);
    setLastName(b.lastName); setFirstName(b.firstName); setMiddleName(b.middleName ?? '');
    // Дата выдачи ещё не стоит — подставляем сегодняшнюю; она запишется после «Сохранить данные».
    setBirthYear(String(b.birthYear)); setIssuedAt(b.issuedAt ?? todayIso()); setNumber(String(b.number));
  };

  useEffect(() => {
    let alive = true;
    bookletAdminApi.get(bookletId)
      .then(b => { if (alive) fill(b); })
      .catch(e => { if (alive) setError(adminErrorMessage(e, 'Не удалось загрузить книжку.')); });
    return () => { alive = false; };
  }, [bookletId]);

  const run = async (at: typeof errorAt, action: () => Promise<unknown>, done: string, reload = true) => {
    setBusy(true);
    setErrorAt(at);
    setError(null);
    try {
      await action();
      notify(done);
      if (reload) fill(await bookletAdminApi.get(bookletId));
      onChanged();
    } catch (e) { setError(adminErrorMessage(e, 'Не удалось выполнить действие.')); }
    finally { setBusy(false); }
  };

  const edited = item !== null && (lastName !== item.lastName || firstName !== item.firstName || middleName !== (item.middleName ?? '')
    || birthYear !== String(item.birthYear) || issuedAt !== (item.issuedAt ?? ''));

  // Сегодняшнюю дату выдачи подставила сама форма: это не правка администратора.
  const typed = edited && !(item.issuedAt === null && issuedAt === todayIso() && lastName === item.lastName && firstName === item.firstName
    && middleName === (item.middleName ?? '') && birthYear === String(item.birthYear));
  const requestClose = useCloseGuard(() => typed || (item !== null && (number !== String(item.number) || accountId.trim() !== '')), onClose, busy);

  return (
    <Modal isOpen onClose={requestClose} title={item ? `Книжка ${item.label}` : 'Книжка'} maxWidth="max-w-2xl">
      {!item && !error ? <ListSkeleton /> : !item ? <ErrorState message={error ?? ''} /> : (
        <div className="space-y-5 text-sm">
          <div className="flex gap-4">
            {photo && <img src={photo} alt="Фото владельца книжки" className="w-24 aspect-[3/4] object-cover rounded-lg border border-line" />}
            <div className="grid sm:grid-cols-3 gap-3 flex-1">
              <label className="text-ink-500">Фамилия<input value={lastName} onChange={e => setLastName(e.target.value)} maxLength={100} className="mt-1 w-full px-3 py-2 text-sm" /></label>
              <label className="text-ink-500">Имя<input value={firstName} onChange={e => setFirstName(e.target.value)} maxLength={100} className="mt-1 w-full px-3 py-2 text-sm" /></label>
              <label className="text-ink-500">Отчество<input value={middleName} onChange={e => setMiddleName(e.target.value)} maxLength={100} className="mt-1 w-full px-3 py-2 text-sm" /></label>
              <label className="text-ink-500">Год рождения<input inputMode="numeric" value={birthYear} onChange={e => setBirthYear(e.target.value)} maxLength={4} className="mt-1 w-full px-3 py-2 text-sm" /></label>
              <label className="text-ink-500">Дата выдачи<input type="date" value={issuedAt} onChange={e => setIssuedAt(e.target.value)} className="mt-1 w-full px-3 py-2 text-sm" /></label>
            </div>
          </div>
          {!item.issuedAt && issuedAt === todayIso() && (
            <p className="meta">Дата выдачи подставлена сегодняшняя. Нажмите «Сохранить данные», чтобы она записалась в книжку.</p>
          )}
          <FormError>{errorAt === 'data' && error}</FormError>
          <div className="flex justify-end">
            <Button loading={busy} disabled={!edited} onClick={() => void run('data', () => bookletAdminApi.update(item.id, {
              lastName: lastName.trim(), firstName: firstName.trim(), middleName: middleName.trim() || null, birthYear: Number(birthYear), issuedAt: issuedAt || null,
            }), 'Данные книжки сохранены')}>Сохранить данные</Button>
          </div>

          <fieldset className="border-t border-line pt-4 space-y-2">
            <legend className="font-semibold text-ink-900">Номер</legend>
            <FormError>{errorAt === 'number' && error}</FormError>
            {isSystemAdmin ? (
              <div className="flex flex-wrap items-start gap-3">
                <div className="min-w-[14rem] flex-1">
                  <BookletNumberField value={number} onChange={setNumber} check={check}
                    hint="Номер уникален и не используется повторно: занятый номер сохранить нельзя. Изменение записывается в журнал." />
                </div>
                <Button variant="secondary" loading={busy} className="mt-6"
                  disabled={numberLabel(number) === null || numberLabel(number) === item.label || check.status === 'taken'}
                  onClick={() => void run('number', () => bookletAdminApi.changeNumber(item.id, numberLabel(number) ?? ''), 'Номер изменён')}>Изменить номер</Button>
              </div>
            ) : <p className="meta">Номер {item.label}. Менять номер может только системный администратор.</p>}
            <p className="meta">
              {item.issuedBy
                ? <>Заполнил и выдал: <strong className="text-ink-900">{item.issuedBy.name}</strong> ({item.issuedBy.email}), {new Date(item.createdAt).toLocaleDateString('ru-RU')}.</>
                : 'Выдавшего администратора нет: книжка загружена из файла.'}
            </p>
          </fieldset>

          <fieldset className="border-t border-line pt-4 space-y-2">
            <legend className="font-semibold text-ink-900">Аккаунт</legend>
            {item.userId ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-ink-700">{item.accountName || '—'} · {item.accountEmail}</span>
                <code className="rounded bg-surface-3 px-1.5 py-0.5 text-[12px] text-ink-500" title="ID пользователя">{item.userId}</code>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run('release', () => bookletAdminApi.reassign(item.id, null), 'Книжка снята с аккаунта')}>Снять с аккаунта</Button>
              </div>
            ) : (
              <p className="text-ink-500">{item.accountDeleted ? 'Аккаунт удалён: номер и данные сохранены.' : 'Книжка не привязана к аккаунту.'}</p>
            )}
            <FormError>{errorAt === 'release' && error}</FormError>
            {!!item.scans?.length && (
              <div className="space-y-2 pt-1">
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-400">Скан бумажной книжки от владельца ({item.scans.length} стр.)</p>
                <BookletScanGallery scans={item.scans} admin />
              </div>
            )}
            {item.freeAccounts.length > 0 && (
              <div className="space-y-1">
                <p className="text-ink-500">Подходят по имени и году рождения:</p>
                {item.freeAccounts.map(a => (
                  <div key={a.id} className="flex flex-wrap items-center gap-2">
                    <span>{a.name} · {a.email}</span>
                    <Button size="sm" variant="secondary" disabled={busy} onClick={() => void run('account', () => bookletAdminApi.reassign(item.id, a.id), 'Книжка передана аккаунту')}>Передать</Button>
                  </div>
                ))}
              </div>
            )}
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-ink-500">Передать другому аккаунту (идентификатор)<input value={accountId} onChange={e => setAccountId(e.target.value)} placeholder="xxxxxxxx-xxxx-…" className="mt-1 block w-72 px-3 py-2 text-sm" /></label>
              <Button size="sm" variant="secondary" loading={busy} disabled={!accountId.trim()} onClick={() => void run('account', async () => { await bookletAdminApi.reassign(item.id, accountId.trim()); setAccountId(''); }, 'Книжка передана аккаунту')}>Передать</Button>
            </div>
            <FormError>{errorAt === 'account' && error}</FormError>
          </fieldset>

          {item.sameBooklets.length > 0 && (
            <div role="alert" className="p-3 rounded-lg border border-warning-200 bg-warning-50 text-warning-700">
              Есть другая книжка того же человека: {item.sameBooklets.map(b => b.label).join(', ')}. На человека приходится одна: проверьте, не дубль ли это.
            </div>
          )}
          <div className="flex justify-end"><Button variant="secondary" onClick={requestClose}>Закрыть</Button></div>
        </div>
      )}
    </Modal>
  );
}
