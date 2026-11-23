import { useState } from 'react';
import { bookletAdminApi } from '../../../api/booklet';
import type { BookletAccount } from '../../../types/booklet';
import { adminErrorMessage } from '../../../utils/adminErrors';
import { useNotification } from '../../../context/NotificationContext';
import { Modal } from '../../Modal';
import { Button } from '../../ui/Button';
import { BookletAccountPicker } from './BookletAccountCard';

/**
 * Выдать книжку без заявки: бумажная книжка уже есть или человек пришёл сам. Аккаунт находится поиском (по почте,
 * ФИО, логину, ID, старому id) и показывается карточкой с идентификатором — видно, кому присваивается номер.
 * ФИО и год рождения подставляются из профиля, их можно поправить по документу. Номер можно не вписывать:
 * будет V-00 и старый id аккаунта, если он свободен, иначе следующий свободный.
 */
export function CreateBookletModal({ onClose, onCreated, initialAccount = null }: { onClose: () => void; onCreated: () => void; initialAccount?: BookletAccount | null }) {
  const { notify } = useNotification();
  const [number, setNumber] = useState('');
  // Открыта из очереди сканов: аккаунт уже выбран, ФИО и год рождения взяты из профиля.
  const [lastName, setLastName] = useState(initialAccount?.lastName ?? '');
  const [firstName, setFirstName] = useState(initialAccount?.firstName ?? '');
  const [middleName, setMiddleName] = useState(initialAccount?.middleName ?? '');
  const [birthYear, setBirthYear] = useState(initialAccount?.birthYear ? String(initialAccount.birthYear) : '');
  const [issuedAt, setIssuedAt] = useState('');
  const [account, setAccount] = useState<BookletAccount | null>(initialAccount);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pickAccount = (a: BookletAccount | null) => {
    setAccount(a);
    if (!a) return;
    // Пустые поля берём из профиля; уже вписанное по документу не трогаем.
    if (!lastName.trim() && a.lastName) setLastName(a.lastName);
    if (!firstName.trim() && a.firstName) setFirstName(a.firstName);
    if (!middleName.trim() && a.middleName) setMiddleName(a.middleName);
    if (!birthYear.trim() && a.birthYear) setBirthYear(String(a.birthYear));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lastName.trim() || !firstName.trim()) { setError('Укажите фамилию и имя.'); return; }
    if (!/^\d{4}$/.test(birthYear.trim())) { setError('Год рождения — четыре цифры, например 2005.'); return; }
    if (account?.bookletLabel) { setError(`У этого аккаунта уже есть книжка ${account.bookletLabel}: на человека приходится одна.`); return; }
    setBusy(true);
    setError(null);
    try {
      const created = await bookletAdminApi.create({
        number: number.trim() || account?.suggestedLabel || null, userId: account?.id ?? null, lastName: lastName.trim(), firstName: firstName.trim(),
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
  return (
    <Modal isOpen onClose={() => (busy ? undefined : onClose())} title="Выдать книжку без заявки" maxWidth="max-w-2xl">
      <form onSubmit={submit} className="space-y-4 text-sm" noValidate>
        {error && <div role="alert" className="p-3 bg-danger-50 text-danger-700 border border-danger-200 rounded-lg">{error}</div>}

        <BookletAccountPicker value={account} onChange={pickAccount} />

        <fieldset className="space-y-3">
          <legend className="mb-1 font-semibold text-ink-900">Данные книжки (как в документе)</legend>
          <div className="grid sm:grid-cols-3 gap-3">
            <label className="text-ink-500">Фамилия *<input value={lastName} onChange={e => setLastName(e.target.value)} maxLength={100} className={field} /></label>
            <label className="text-ink-500">Имя *<input value={firstName} onChange={e => setFirstName(e.target.value)} maxLength={100} className={field} /></label>
            <label className="text-ink-500">Отчество<input value={middleName} onChange={e => setMiddleName(e.target.value)} maxLength={100} className={field} /></label>
          </div>
          <div className="grid sm:grid-cols-3 gap-3">
            <label className="text-ink-500">Год рождения *<input inputMode="numeric" value={birthYear} onChange={e => setBirthYear(e.target.value)} maxLength={4} className={field} /></label>
            <label className="text-ink-500">Номер книжки
              <input value={number} onChange={e => setNumber(e.target.value)} placeholder={account?.suggestedLabel ?? 'V-00414'} aria-describedby="bk-new-number-hint" className={field} />
            </label>
            <label className="text-ink-500">Дата выдачи<input type="date" value={issuedAt} onChange={e => setIssuedAt(e.target.value)} className={field} /></label>
          </div>
          <p id="bk-new-number-hint" className="text-xs text-ink-400">
            {account?.suggestedLabel
              ? `Если не вписать, будет ${account.suggestedLabel} — по id ${account.legacyWpId} со старого сайта.`
              : 'V-00 и число. Если не вписать, будет следующий свободный номер.'}
          </p>
        </fieldset>

        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>Отмена</Button>
          <Button type="submit" loading={busy}>Выдать книжку</Button>
        </div>
      </form>
    </Modal>
  );
}
