import { useCallback, useEffect, useState } from 'react';
import { adminApi } from '../../api/admin';
import { useAuth } from '../../context/AuthContext';
import { useNotification } from '../../context/NotificationContext';
import { useDebounced } from '../../hooks/useListHelpers';
import { adminErrorMessage } from '../../utils/adminErrors';
import { ADMIN_ROLE_PRESETS, ADMIN_SECTIONS, adminRoleLabel, orderedSections } from '../../utils/adminSections';
import type { AdminUserListItemDto } from '../../types/admin';
import { Button } from '../ui/Button';
import { useConfirm } from '../ui/ConfirmDialog';
import { SearchInput } from '../ui/Input';
import { AdminAccessPanel } from './AdminAccessPanel';
import { SectionChecklist } from './SectionChecklist';

const ROLE_NAMES: Record<AdminUserListItemDto['role'], string> = { Volunteer: 'Волонтёр', Organizer: 'Организатор', Admin: 'Администратор' };

const sectionNames = (sections: readonly string[]) =>
  ADMIN_SECTIONS.filter(s => sections.includes(s.key)).map(s => s.label).join(', ') || 'нет разделов';

/**
 * Вкладка «Права» в «Пользователях» (только главному администратору): кто сейчас администратор и с какими правами,
 * выдача прав новому человеку (модератор, аналитик, контент-администратор, координатор, свои галочки или полный доступ),
 * изменение и снятие прав. Сервер проверяет то же самое: менять права может только главный администратор и не себе.
 */
export function AdminRightsTab() {
  const { user: me } = useAuth();
  const { notify } = useNotification();
  const confirm = useConfirm();
  const [admins, setAdmins] = useState<AdminUserListItemDto[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);

  const load = useCallback(() => {
    setFailed(false);
    adminApi.getUsers(0, 100, undefined, 'Admin', undefined, undefined, 'name', 'asc')
      .then(r => setAdmins(r.Items ?? []))
      .catch(() => { setAdmins([]); setFailed(true); });
  }, []);
  useEffect(() => { load(); }, [load]);

  const revoke = async (u: AdminUserListItemDto) => {
    if (!(await confirm({ title: 'Снять права?', message: `${u.fullName} потеряет доступ к админ-панели и станет волонтёром.`, confirmLabel: 'Снять права', danger: true }))) return;
    try {
      await adminApi.changeUserRole(u.id, 'Volunteer');
      notify(`${u.fullName}: права сняты`);
      load();
    } catch (e) {
      notify(adminErrorMessage(e, 'Не удалось снять права. Попробуйте ещё раз.'), 'error');
    }
  };

  return (
    <div className="space-y-6">
      <GrantRights onGranted={load} />

      <section className="space-y-3" aria-labelledby="admins-now">
        <h2 id="admins-now" className="text-[15px] font-semibold text-ink-900">У кого есть права сейчас</h2>
        {admins === null ? (
          <p className="text-sm text-ink-400">Загрузка…</p>
        ) : failed ? (
          <p role="alert" className="text-sm text-danger-700">Не удалось загрузить список. <button type="button" className="underline" onClick={load}>Повторить</button></p>
        ) : admins.length === 0 ? (
          <p className="text-sm text-ink-400">Администраторов нет.</p>
        ) : (
          <ul className="divide-y divide-line rounded-card border border-line" aria-label="Администраторы">
            {admins.map(u => {
              const self = u.id === me?.id;
              return (
                <li key={u.id} className="px-4 py-3 space-y-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-ink-900">{u.fullName}{self && <span className="meta ml-2">это вы</span>}</p>
                      <p className="meta truncate">{u.email}</p>
                    </div>
                    <div className="text-sm text-right">
                      <p className="font-medium text-ink-900">{adminRoleLabel(u.adminSections)}</p>
                      <p className="meta">{u.adminSections == null ? 'все разделы и системные страницы' : sectionNames(u.adminSections)}</p>
                    </div>
                    {!self && (
                      <div className="flex gap-2">
                        <Button size="sm" variant="secondary" onClick={() => setEditing(editing === u.id ? null : u.id)} aria-expanded={editing === u.id}>
                          {editing === u.id ? 'Закрыть' : 'Изменить права'}
                        </Button>
                        <Button size="sm" variant="danger" onClick={() => void revoke(u)}>Снять права</Button>
                      </div>
                    )}
                  </div>
                  {editing === u.id && (
                    <AdminAccessPanel userId={u.id} initial={u.adminSections ?? null} onSaved={() => { setEditing(null); load(); }} />
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

/** Выдать права человеку, у которого их ещё нет: найти его, выбрать готовую роль или галочки, сохранить. */
function GrantRights({ onGranted }: { onGranted: () => void }) {
  const { user: me } = useAuth();
  const { notify } = useNotification();
  const confirm = useConfirm();
  const [search, setSearch] = useState('');
  const query = useDebounced(search.trim(), 300);
  const [found, setFound] = useState<AdminUserListItemDto[] | null>(null);
  const [person, setPerson] = useState<AdminUserListItemDto | null>(null);
  const [full, setFull] = useState(false);
  const [sections, setSections] = useState<string[]>(orderedSections(ADMIN_ROLE_PRESETS[0].sections));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (query.length < 2) return;
    let alive = true;
    adminApi.getUsers(0, 20, query, undefined, true)
      .then(r => { if (alive) setFound((r.Items ?? []).filter(u => u.role !== 'Admin' && u.id !== me?.id)); })
      .catch(() => { if (alive) setFound([]); });
    return () => { alive = false; };
  }, [query, me?.id]);

  // Короче двух букв не ищем; прошлый ответ тогда просто не показываем.
  const shown = query.length < 2 ? null : found;

  const save = async () => {
    if (!person || busy) return;
    const ok = await confirm({
      title: 'Выдать права?',
      message: full
        ? `${person.fullName} получит полный доступ к админ-панели: пользователям, ролям, базе данных и журналу.`
        : `${person.fullName} получит роль «${adminRoleLabel(sections)}» и увидит разделы: ${sectionNames(sections)}.${person.role === 'Organizer' ? ' Права организатора в организациях будут сняты.' : ''}`,
      confirmLabel: 'Выдать права',
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      await adminApi.changeUserRole(person.id, 'Admin', { adminSections: full ? null : orderedSections(sections) });
      notify(`${person.fullName}: ${full ? 'Главный администратор' : adminRoleLabel(sections)}`);
      setPerson(null);
      setSearch('');
      onGranted();
    } catch (e) {
      setError(adminErrorMessage(e, 'Не удалось выдать права. Попробуйте ещё раз.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-card border border-line p-4 space-y-3" aria-labelledby="grant-rights">
      <h2 id="grant-rights" className="text-[15px] font-semibold text-ink-900">Выдать права</h2>
      <p className="text-xs text-ink-400">
        Найдите человека и выберите готовую роль: модератор, аналитик, контент-администратор, координатор. Галочки можно поправить вручную.
        Ограниченный администратор не видит системные страницы, роли и удаление аккаунтов.
      </p>

      {person ? (
        <div className="flex flex-wrap items-center gap-3 rounded-control bg-surface-2 px-3 py-2">
          <div className="min-w-0 flex-1">
            <p className="font-medium text-ink-900">{person.fullName}</p>
            <p className="meta truncate">{person.email} · сейчас: {ROLE_NAMES[person.role]}</p>
          </div>
          <Button size="sm" variant="secondary" onClick={() => setPerson(null)}>Выбрать другого</Button>
        </div>
      ) : (
        <div className="space-y-2">
          <SearchInput label="Найти человека" placeholder="Имя или email, от 2 букв" value={search} onChange={setSearch} />
          {shown !== null && (shown.length === 0 ? (
            <p className="text-xs text-ink-400">Никого не нашлось. Администраторы и заблокированные в поиск не попадают.</p>
          ) : (
            <ul className="divide-y divide-line rounded-control border border-line" aria-label="Найденные люди">
              {shown.map(u => (
                <li key={u.id}>
                  <button type="button" onClick={() => setPerson(u)} className="w-full px-3 py-2 text-left hover:bg-surface-2">
                    <span className="font-medium text-ink-900">{u.fullName}</span>
                    <span className="meta ml-2">{u.email} · {ROLE_NAMES[u.role]}</span>
                  </button>
                </li>
              ))}
            </ul>
          ))}
        </div>
      )}

      {person && (
        <div className="space-y-3">
          <label className="flex items-start gap-2 text-sm text-ink-700">
            <input type="radio" name="grant-level" checked={!full} onChange={() => setFull(false)} className="mt-1" />
            <span><span className="font-medium">Ограниченные права</span> — готовая роль или свои галочки</span>
          </label>
          {!full && <SectionChecklist chosen={sections} onChange={setSections} />}
          <label className="flex items-start gap-2 text-sm text-ink-700">
            <input type="radio" name="grant-level" checked={full} onChange={() => setFull(true)} className="mt-1" />
            <span><span className="font-medium">Главный администратор</span> — полный доступ</span>
          </label>
          {error && <p role="alert" className="text-xs text-danger-700">{error}</p>}
          <Button onClick={() => void save()} loading={busy} disabled={!full && sections.length === 0}>Выдать права</Button>
        </div>
      )}
    </section>
  );
}
