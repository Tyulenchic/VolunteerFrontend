import { useState } from 'react';
import { databaseApi, isDbAccessRequired, type UserField, type UsersExportQuery } from '../../../api/databaseBrowser';
import { LongWaitHint } from '../../../components/LongWaitHint';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { Segmented } from '../../../components/ui/Segmented';
import { useNotification } from '../../../context/NotificationContext';
import { mapApiError } from '../../../utils/apiError';

const FIELDS: { key: UserField; label: string; fixed?: boolean }[] = [
  { key: 'id', label: 'ID', fixed: true },
  { key: 'email', label: 'Почта', fixed: true },
  { key: 'lastName', label: 'Фамилия' },
  { key: 'firstName', label: 'Имя' },
  { key: 'middleName', label: 'Отчество' },
  { key: 'birthYear', label: 'Год рождения' },
  { key: 'city', label: 'Город' },
  { key: 'phone', label: 'Телефон' },
  { key: 'role', label: 'Роль' },
  { key: 'status', label: 'Статус' },
  { key: 'emailConfirmed', label: 'Почта подтверждена' },
  { key: 'registeredAt', label: 'Регистрация' },
  { key: 'lastLoginAt', label: 'Последний вход' },
];

const ROLES = [
  { value: 'Volunteer', label: 'Волонтёры' },
  { value: 'Organizer', label: 'Организаторы' },
  { value: 'Admin', label: 'Администраторы' },
];

/**
 * Выгрузка пользователей в файл, который можно хранить и загрузить обратно во вкладке «Импорт данных».
 * Пароли, их хеши и токены в файл не попадают никогда; ID и почта — всегда: по ним импорт находит аккаунт,
 * поэтому участия, книжки и прочие связанные данные при повторном импорте остаются привязанными к тем же людям.
 */
export function ExportSection({ onAccessLost }: { onAccessLost: () => void }) {
  const { notify } = useNotification();
  const [query, setQuery] = useState<UsersExportQuery>({ format: 'xlsx', status: 'all', roles: [], emailConfirmed: 'any', fields: FIELDS.map(f => f.key) });
  const [busy, setBusy] = useState(false);

  const toggle = <T extends string>(list: T[], value: T): T[] => (list.includes(value) ? list.filter(v => v !== value) : [...list, value]);

  const run = async () => {
    setBusy(true);
    try {
      await databaseApi.exportUsers(query);
    } catch (err) {
      if (isDbAccessRequired(err)) onAccessLost(); else notify(mapApiError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card padding="md" className="space-y-5">
      <div>
        <h2 className="text-base font-semibold text-ink-900">Экспорт данных</h2>
        <p className="meta mt-1">Файл в кодировке UTF-8, пригодный для повторного импорта. Без паролей, хешей и токенов.</p>
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium text-ink-900">Формат</p>
        <Segmented label="Формат файла" value={query.format} onChange={format => setQuery(q => ({ ...q, format }))}
          options={[{ value: 'xlsx', label: 'Excel (XLSX)', icon: 'fa-file-excel' }, { value: 'csv', label: 'CSV', icon: 'fa-file-csv' }, { value: 'json', label: 'JSON', icon: 'fa-file-code' }]} />
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-2">
          <p className="text-sm font-medium text-ink-900">Статус</p>
          <Segmented label="Статус" value={query.status} onChange={status => setQuery(q => ({ ...q, status }))}
            options={[{ value: 'all', label: 'Все' }, { value: 'active', label: 'Активные' }, { value: 'blocked', label: 'Заблокированные' }]} />
        </div>
        <div className="space-y-2">
          <p className="text-sm font-medium text-ink-900">Почта</p>
          <Segmented label="Подтверждение почты" value={query.emailConfirmed} onChange={emailConfirmed => setQuery(q => ({ ...q, emailConfirmed }))}
            options={[{ value: 'any', label: 'Любая' }, { value: 'true', label: 'Подтверждена' }, { value: 'false', label: 'Не подтверждена' }]} />
        </div>
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-ink-900">Роли <span className="meta font-normal">(ничего не отмечено — все)</span></legend>
        <div className="flex flex-wrap gap-4">
          {ROLES.map(r => (
            <label key={r.value} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={query.roles.includes(r.value)} onChange={() => setQuery(q => ({ ...q, roles: toggle(q.roles, r.value) }))} />{r.label}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-ink-900">Поля</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {FIELDS.map(f => (
            <label key={f.key} className="flex items-center gap-2 text-sm" title={f.fixed ? 'Нужно, чтобы файл можно было загрузить обратно' : undefined}>
              <input type="checkbox" checked={f.fixed || query.fields.includes(f.key)} disabled={f.fixed}
                onChange={() => setQuery(q => ({ ...q, fields: toggle(q.fields, f.key) }))} />{f.label}{f.fixed && <span className="meta">(всегда)</span>}
            </label>
          ))}
        </div>
        <p className="meta">Роль, статус и даты в файле только для чтения: при импорте они не меняются.</p>
      </fieldset>

      <Button loading={busy} onClick={() => void run()}><i className="fas fa-file-arrow-down" aria-hidden />Выгрузить</Button>
      <LongWaitHint />
    </Card>
  );
}
