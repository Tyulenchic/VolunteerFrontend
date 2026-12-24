import { useState } from 'react';
import { bookletAdminApi } from '../../../api/booklet';
import type { BookletAccount } from '../../../types/booklet';
import { adminErrorMessage } from '../../../utils/adminErrors';
import { useAuth } from '../../../context/AuthContext';
import { useNotification } from '../../../context/NotificationContext';
import { useCloseGuard, useFormDirty } from '../../../hooks/useCloseGuard';
import { Modal } from '../../Modal';
import { FormError } from '../../ui/FormError';
import { Button } from '../../ui/Button';
import { todayIso } from '../../../utils/todayIso';
import { BookletAccountPicker } from './BookletAccountCard';
import { BookletNumberField, numberLabel, useBookletNumberCheck } from './BookletNumberField';

/**
 * Выдать книжку без заявки: бумажная книжка уже есть или человек пришёл сам. Аккаунт находится поиском (по почте,
 * ФИО, логину, ID) и показывается карточкой с числовым ID. При выборе аккаунта номер сразу подставляется значением:
 * V- и его числовой ID (V-01234); подставленное можно исправить — тогда проверяется, не занят ли номер чужой книжкой.
 * ФИО и год рождения берутся из профиля, их можно поправить по документу. Внизу написано, кто выдаёт книжку:
 * это администратор, он сохраняется в карточке книжки и в журнале действий.
 */
/**
 * Имя, отчество, год рождения после выбора или смены аккаунта. Поле, взятое из прежнего профиля, меняется
 * на данные нового аккаунта (или очищается); вписанное руками не трогаем. Пустое заполняется из профиля.
 */
export function bookletNameAfterPick(
  previous: Pick<BookletAccount, 'lastName' | 'firstName' | 'middleName' | 'birthYear'> | null,
  next: Pick<BookletAccount, 'lastName' | 'firstName' | 'middleName' | 'birthYear'> | null,
  current: { lastName: string; firstName: string; middleName: string; birthYear: string },
): { lastName: string; firstName: string; middleName: string; birthYear: string } {
  const take = (value: string, prevValue: string | null | undefined, nextValue: string | null | undefined) => {
    const fromPrevious = !!value.trim() && prevValue != null && value.trim() === String(prevValue).trim();
    return !value.trim() || fromPrevious ? (nextValue != null ? String(nextValue) : '') : value;
  };
  return {
    lastName: take(current.lastName, previous?.lastName, next?.lastName),
    firstName: take(current.firstName, previous?.firstName, next?.firstName),
    middleName: take(current.middleName, previous?.middleName, next?.middleName),
    birthYear: take(current.birthYear, previous?.birthYear ? String(previous.birthYear) : null, next?.birthYear ? String(next.birthYear) : null),
  };
}

export function CreateBookletModal({ onClose, onCreated, initialAccount = null }: { onClose: () => void; onCreated: () => void; initialAccount?: BookletAccount | null }) {
  const { notify } = useNotification();
  const { user: admin } = useAuth();
  // Открыта из очереди сканов: аккаунт уже выбран, ФИО и год рождения взяты из профиля.
  const [number, setNumber] = useState(initialAccount?.userNumber != null ? String(initialAccount.userNumber) : '');
  const [lastName, setLastName] = useState(initialAccount?.lastName ?? '');
  const [firstName, setFirstName] = useState(initialAccount?.firstName ?? '');
  const [middleName, setMiddleName] = useState(initialAccount?.middleName ?? '');
  const [birthYear, setBirthYear] = useState(initialAccount?.birthYear ? String(initialAccount.birthYear) : '');
  const [issuedAt, setIssuedAt] = useState(todayIso);
  const [account, setAccount] = useState<BookletAccount | null>(initialAccount);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const check = useBookletNumberCheck(number);
  const dirty = useFormDirty([number, lastName, firstName, middleName, birthYear, issuedAt, account?.id]);
  const requestClose = useCloseGuard(() => dirty, onClose, busy);
  const adminName = admin ? ([admin.lastName, admin.firstName].filter(Boolean).join(' ') || admin.email) : null;

  const pickAccount = (a: BookletAccount | null) => {
    const previous = account;
    const previousNumber = previous?.userNumber != null ? String(previous.userNumber) : null;
    setAccount(a);
    const next = bookletNameAfterPick(previous, a, { lastName, firstName, middleName, birthYear });
    setLastName(next.lastName);
    setFirstName(next.firstName);
    setMiddleName(next.middleName);
    setBirthYear(next.birthYear);
    if (!a) {
      // Подставленный номер ушёл вместе с аккаунтом; вписанный руками остаётся.
      if (previousNumber !== null && number === previousNumber) setNumber('');
      return;
    }
    if (a.userNumber != null && (number === '' || number === previousNumber)) setNumber(String(a.userNumber));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lastName.trim() || !firstName.trim()) { setError('Укажите фамилию и имя.'); return; }
    if (!/^\d{4}$/.test(birthYear.trim())) { setError('Год рождения — четыре цифры, например 2005.'); return; }
    if (account?.bookletLabel) { setError(`У этого аккаунта уже есть книжка ${account.bookletLabel}: на человека приходится одна.`); return; }
    if (check.status === 'taken') { setError(`Номер ${check.label} уже занят. Впишите другой свободный номер.`); return; }
    if (check.status === 'invalid') { setError('Номер должен быть числом больше нуля.'); return; }
    setBusy(true);
    setError(null);
    try {
      const created = await bookletAdminApi.create({
        number: numberLabel(number), userId: account?.id ?? null, lastName: lastName.trim(), firstName: firstName.trim(),
        middleName: middleName.trim() || null, birthYear: Number(birthYear), issuedAt: issuedAt || null,
      });
      notify(`Книжка ${created.label} выдана${account ? ` аккаунту ${account.email}` : ''}`);
      onCreated();
    } catch (err) {
      setError(adminErrorMessage(err, 'Не удалось выдать книжку.'));
    } finally {
      setBusy(false);
    }
  };

  const field = 'mt-1 w-full px-3 py-2 text-sm';
  const hint = account?.userNumber != null
    ? `Подставлен номер по ID ${account.userNumber}. Его можно исправить, если на бумажной книжке номер другой.`
    : account ? 'У аккаунта пока нет числового ID: если не вписать номер, он выдастся вместе с книжкой.' : undefined;
  return (
    <Modal isOpen onClose={requestClose} title="Выдать книжку без заявки" maxWidth="max-w-2xl">
      <form onSubmit={submit} className="space-y-4 text-sm" noValidate>
        <BookletAccountPicker value={account} onChange={pickAccount} />

        <fieldset className="space-y-3">
          <legend className="mb-1 font-semibold text-ink-900">Данные книжки (как в документе)</legend>
          <div className="grid sm:grid-cols-3 gap-3">
            <label className="text-ink-500">Фамилия *<input value={lastName} onChange={e => setLastName(e.target.value)} maxLength={100} className={field} /></label>
            <label className="text-ink-500">Имя *<input value={firstName} onChange={e => setFirstName(e.target.value)} maxLength={100} className={field} /></label>
            <label className="text-ink-500">Отчество<input value={middleName} onChange={e => setMiddleName(e.target.value)} maxLength={100} className={field} /></label>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="text-ink-500">Год рождения *<input inputMode="numeric" value={birthYear} onChange={e => setBirthYear(e.target.value.replace(/\D+/g, ''))} maxLength={4} className={field} /></label>
            <label className="text-ink-500">Дата выдачи<input type="date" value={issuedAt} onChange={e => setIssuedAt(e.target.value)} className={field} /></label>
          </div>
          <BookletNumberField value={number} onChange={setNumber} check={check} hint={hint} />
        </fieldset>

        {adminName && (
          <p className="rounded-lg bg-surface-2 px-3 py-2 text-xs text-ink-500">
            Книжку заполняет и выдаёт: <strong className="text-ink-900">{adminName}</strong>. Это сохранится в карточке книжки и в журнале действий.
          </p>
        )}

        <FormError>{error}</FormError>

        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="secondary" onClick={requestClose} disabled={busy}>Отмена</Button>
          <Button type="submit" loading={busy} disabled={check.status === 'taken'}>Выдать книжку</Button>
        </div>
      </form>
    </Modal>
  );
}
