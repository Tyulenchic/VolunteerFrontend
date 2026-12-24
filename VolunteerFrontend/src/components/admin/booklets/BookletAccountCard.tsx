import { useEffect, useState } from 'react';
import { bookletAdminApi } from '../../../api/booklet';
import type { BookletAccount } from '../../../types/booklet';
import { copyText } from '../../profile/ShareProfileButton';
import { useNotification } from '../../../context/NotificationContext';
import { BookletScanGallery } from '../../profile/BookletScans';

const ROLE: Record<string, string> = { Volunteer: 'волонтёр', Organizer: 'организатор', Admin: 'администратор' };

/**
 * Кому присваивается номер книжки: идентификатор аккаунта (копируется одной кнопкой) и всё, что нужно сверить
 * с бумагами — ФИО, год рождения, телефон, почта, старый id с прежнего сайта (из него складывается номер V-00…),
 * номер из профиля и уже выданная книжка.
 */
export function BookletAccountCard({ account, title = 'Аккаунт, которому присваивается номер' }: { account: BookletAccount; title?: string }) {
  const { notify } = useNotification();
  const copy = async (text: string, what: string) => notify(await copyText(text) ? `${what} скопирован` : 'Не получилось скопировать', 'info');
  const copyButton = (text: string, what: string) => (
    <button type="button" onClick={() => void copy(text, what)} className="shrink-0 text-brand-600 hover:text-brand-700" aria-label={`Скопировать: ${what}`} title="Скопировать">
      <i className="far fa-copy" aria-hidden />
    </button>
  );
  const rows: Array<[string, React.ReactNode]> = [
    // Первым — числовой ID: из него складывается номер книжки (V- и пять цифр). Длинный технический ID — в конце.
    ['ID пользователя', account.userNumber != null ? (
      <span className="inline-flex flex-wrap items-center gap-2">
        <strong className="text-base tabular-nums">{account.userNumber}</strong>
        {account.suggestedLabel && <span className="text-ink-400">→ номер книжки {account.suggestedLabel}</span>}
        {copyButton(String(account.userNumber), 'ID')}
      </span>
    ) : <span className="text-ink-400">ещё не выдан (выдастся вместе с книжкой)</span>],
    ['ФИО в профиле', account.name || <span className="text-ink-400">не заполнено</span>],
    ['Год рождения', account.birthYear ?? <span className="text-ink-400">не указан</span>],
    ['Телефон', account.phone ? <a href={`tel:${account.phone}`} className="text-brand-600 hover:underline">{account.phone}</a> : <span className="text-ink-400">не указан</span>],
    ['Почта', account.email],
    ['Роль', ROLE[account.role] ?? account.role],
    ['ID на старом сайте', account.legacyWpId != null
      ? <>{account.legacyWpId}{account.userLogin ? <span className="text-ink-400"> · логин {account.userLogin}</span> : null}</>
      : <span className="text-ink-400">нет (аккаунт создан на новом сайте)</span>],
    ['Номер в профиле', account.profileBookNumber ?? <span className="text-ink-400">не вписан</span>],
    ['Выданная книжка', account.bookletLabel ? <span className="font-semibold text-warning-700">{account.bookletLabel}</span> : <span className="text-ink-400">нет</span>],
    ['Технический ID', (
      <span className="inline-flex max-w-full items-center gap-2">
        <code className="truncate rounded bg-surface-3 px-1.5 py-0.5 text-[12px] text-ink-500">{account.id}</code>
        {copyButton(account.id, 'Технический ID')}
      </span>
    )],
  ];
  return (
    <section aria-label={title} className="rounded-lg border border-line bg-surface-2 p-3">
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-400">{title}</h3>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-ink-400">{k}</dt>
            <dd className="min-w-0 break-words text-ink-900">{v}</dd>
          </div>
        ))}
      </dl>
      {account.bookletLabel && (
        <p role="alert" className="mt-2 text-xs text-warning-700">У аккаунта уже есть книжка {account.bookletLabel}: на человека приходится одна.</p>
      )}
      {!!account.scans?.length && (
        <div className="mt-3 space-y-2">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-ink-400">Скан бумажной книжки ({account.scans.length} стр.)</h4>
          <BookletScanGallery scans={account.scans} admin />
        </div>
      )}
    </section>
  );
}

/**
 * Поиск аккаунта для выдачи книжки: по почте, логину, ФИО, идентификатору, старому id или номеру книжки.
 * Выбранный аккаунт показывается карточкой; «Сменить» возвращает к поиску.
 */
export function BookletAccountPicker({ value, onChange }: { value: BookletAccount | null; onChange: (a: BookletAccount | null) => void }) {
  const [q, setQ] = useState('');
  const [items, setItems] = useState<BookletAccount[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const term = q.trim();
    setFailed(false);
    if (term.length < 2) { setItems(null); return; }
    let alive = true;
    const t = window.setTimeout(() => {
      setLoading(true);
      bookletAdminApi.accounts(term)
        .then(list => { if (alive) setItems(list); })
        .catch(() => { if (alive) { setItems(null); setFailed(true); } })
        .finally(() => { if (alive) setLoading(false); });
    }, 300);
    return () => { alive = false; window.clearTimeout(t); };
  }, [q]);

  if (value) {
    return (
      <div className="space-y-2">
        <BookletAccountCard account={value} />
        <button type="button" onClick={() => onChange(null)} className="text-sm text-brand-600 hover:underline">Сменить аккаунт</button>
      </div>
    );
  }
  return (
    <div>
      <label className="block text-ink-500">Аккаунт (необязательно, можно привязать позже)
        <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Почта, ФИО, логин, ID, старый id или номер книжки"
          className="mt-1 w-full px-3 py-2 text-sm" aria-describedby="bk-acc-hint" />
      </label>
      <p id="bk-acc-hint" className="mt-1 text-xs text-ink-400">Найдите человека, чтобы книжка сразу появилась в его профиле.</p>
      {loading && <p className="mt-2 text-xs text-ink-400" role="status">Ищем…</p>}
      {failed && !loading && <p className="mt-2 text-xs text-danger-700" role="status">Не удалось выполнить поиск. Измените запрос и попробуйте ещё раз.</p>}
      {items && !loading && (items.length === 0
        ? <p className="mt-2 text-xs text-ink-400" role="status">Ничего не найдено</p>
        : (
          <ul className="mt-2 max-h-56 divide-y divide-line overflow-y-auto rounded-lg border border-line">
            {items.map(a => (
              <li key={a.id}>
                <button type="button" onClick={() => onChange(a)} className="flex w-full flex-col items-start gap-0.5 px-3 py-2 text-left hover:bg-surface-2">
                  <span className="font-medium text-ink-900">{a.name || a.email}{a.birthYear ? <span className="text-ink-400">, {a.birthYear}</span> : null}</span>
                  <span className="text-xs text-ink-400">
                    {a.email}{a.legacyWpId != null ? ` · старый id ${a.legacyWpId}` : ''}{a.bookletLabel ? ` · книжка ${a.bookletLabel}` : ''}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ))}
    </div>
  );
}
