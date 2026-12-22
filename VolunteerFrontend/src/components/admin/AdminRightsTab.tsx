import { useCallback, useEffect, useState } from 'react';
import { adminApi } from '../../api/admin';
import { useAuth } from '../../context/AuthContext';
import { useNotification } from '../../context/NotificationContext';
import { useDebounced } from '../../hooks/useListHelpers';
import { adminErrorMessage } from '../../utils/adminErrors';
import { ADMIN_ROLE_PRESETS, ADMIN_SECTIONS, adminRoleLabel, isProtectedAdmin, orderedSections } from '../../utils/adminSections';
import type { AdminUserListItemDto } from '../../types/admin';
import { Button } from '../ui/Button';
import { useConfirm } from '../ui/ConfirmDialog';
import { SearchInput } from '../ui/Input';
import { AdminAccessPanel } from './AdminAccessPanel';
import { SectionChecklist } from './SectionChecklist';

const ROLE_NAMES: Record<AdminUserListItemDto['role'], string> = { Volunteer: 'Волонтёр', Organizer: 'Организатор', Admin: 'Администратор' };

const sectionNames = (sections: readonly string[]) =>
  ADMIN_SECTIONS.filter(s => sections.includes(s.key)).map(s => s.label).join(', ') || 'нет разделов';

/** Сервер отдаёт не больше 100 строк за раз: администраторов догружаем страницами, но не больше этого числа. */
const ADMINS_PAGE = 100;
const ADMINS_LIMIT = 1000;
/** Поиск берёт у сервера максимум строк (100), отбрасывает администраторов и показывает первые 20 из оставшихся. */
const SEARCH_FETCH = 100;
const SEARCH_SHOW = 20;

async function loadAdmins(): Promise<{ items: AdminUserListItemDto[]; total: number }> {
  const items: AdminUserListItemDto[] = [];
  let total: number;
  do {
    const r = await adminApi.getUsers(items.length, ADMINS_PAGE, undefined, 'Admin', undefined, undefined, 'name', 'asc');
    const page = r.Items ?? [];
    total = r.Total ?? page.length;
    for (const u of page) if (!items.some(x => x.id === u.id)) items.push(u);
    if (page.length === 0) break;
  } while (items.length < total && items.length < ADMINS_LIMIT);
  return { items, total: Math.max(total, items.length) };
}

/**
 * Вкладка «Права» в «Пользователях» (главному администратору и владельцу раздела «Права»): кто сейчас администратор
 * и с какими правами, выдача прав новому человеку (модератор, аналитик, контент-администратор, координатор, свои галочки
 * или полный доступ), изменение и снятие прав. Сервер проверяет то же самое: себе права не меняет никто, а владелец
 * «Прав» не выдаёт полный доступ и сам раздел «Права» и не трогает главных администраторов и других владельцев «Прав».
 */
export function AdminRightsTab() {
  const { user: me, isSystemAdmin } = useAuth();
  const { notify } = useNotification();
  const confirm = useConfirm();
  const [admins, setAdmins] = useState<AdminUserListItemDto[] | null>(null);
  const [adminsTotal, setAdminsTotal] = useState(0);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  // У кого сейчас снимаются права: кнопка в его строке заблокирована, второй такой же запрос не уйдёт.
  const [revoking, setRevoking] = useState<string | null>(null);

  const load = useCallback(() => {
    setFailed(false);
    loadAdmins()
      .then(r => { setAdmins(r.items); setAdminsTotal(r.total); })
      .catch(() => { setAdmins([]); setFailed(true); });
  }, []);
  useEffect(() => { load(); }, [load]);

  const revoke = async (u: AdminUserListItemDto) => {
    if (revoking) return;
    if (!(await confirm({ title: 'Снять права?', message: `${u.fullName} потеряет доступ к админ-панели и станет волонтёром.`, confirmLabel: 'Снять права', danger: true }))) return;
    setRevoking(u.id);
    try {
      await adminApi.changeUserRole(u.id, 'Volunteer');
      notify(`${u.fullName}: права сняты`);
      load();
    } catch (e) {
      notify(adminErrorMessage(e, 'Не удалось снять права. Попробуйте ещё раз.'), 'error');
    } finally {
      setRevoking(null);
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
          <>
          {adminsTotal > admins.length && (
            <p className="text-xs text-ink-400">Показаны первые {admins.length} из {adminsTotal} администраторов.</p>
          )}
          <ul className="divide-y divide-line rounded-card border border-line" aria-label="Администраторы">
            {admins.map(u => {
              const self = u.id === me?.id;
              // Сервер присылает разделы не всем, кто смотрит: нет поля — права неизвестны, это не «Главный администратор».
              const known = u.adminSections !== undefined;
              // Главного и владельца «Прав» меняет только главный администратор.
              const editable = known && (isSystemAdmin || !isProtectedAdmin(u.adminSections));
              return (
                <li key={u.id} className="px-4 py-3 space-y-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-ink-900">{u.fullName}{self && <span className="meta ml-2">это вы</span>}</p>
                      <p className="meta truncate">{u.email}</p>
                    </div>
                    <div className="text-sm text-right">
                      <p className="font-medium text-ink-900">{known ? adminRoleLabel(u.adminSections) : 'Администратор'}</p>
                      {known && <p className="meta">{u.adminSections == null ? 'все разделы и системные страницы' : sectionNames(u.adminSections)}</p>}
                    </div>
                    {!self && editable && (
                      <div className="flex gap-2">
                        {known && (
                          <Button size="sm" variant="secondary" onClick={() => setEditing(editing === u.id ? null : u.id)} aria-expanded={editing === u.id}>
                            {editing === u.id ? 'Закрыть' : 'Изменить права'}
                          </Button>
                        )}
                        <Button size="sm" variant="danger" onClick={() => void revoke(u)} loading={revoking === u.id} disabled={revoking !== null}>Снять права</Button>
                      </div>
                    )}
                  </div>
                  {editable && editing === u.id && (
                    <AdminAccessPanel userId={u.id} initial={u.adminSections ?? null} isSystemAdmin={isSystemAdmin} onSaved={() => { setEditing(null); load(); }} />
                  )}
                </li>
              );
            })}
          </ul>
          </>
        )}
      </section>
    </div>
  );
}

/** Выдать права человеку, у которого их ещё нет: найти его, выбрать готовую роль или галочки, сохранить. */
const DEFAULT_SECTIONS = orderedSections(ADMIN_ROLE_PRESETS[0].sections);

function GrantRights({ onGranted }: { onGranted: () => void }) {
  const { user: me, isSystemAdmin } = useAuth();
  const { notify } = useNotification();
  const confirm = useConfirm();
  const [search, setSearch] = useState('');
  const query = useDebounced(search.trim(), 300);
  const [found, setFound] = useState<AdminUserListItemDto[] | null>(null);
  const [searchFailed, setSearchFailed] = useState(false);
  const [searchAttempt, setSearchAttempt] = useState(0);
  const [person, setPerson] = useState<AdminUserListItemDto | null>(null);
  const [full, setFull] = useState(false);
  const [sections, setSections] = useState<string[]>(DEFAULT_SECTIONS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Каждый новый человек начинает с ограниченных прав и первого готового набора: выбор для прошлого не переносится.
  const choose = (u: AdminUserListItemDto) => {
    setPerson(u);
    setFull(false);
    setSections(DEFAULT_SECTIONS);
    setError(null);
  };

  useEffect(() => {
    if (query.length < 2) return;
    let alive = true;
    // Администраторов отбрасываем из широкой выборки, а не из первых 20 совпадений: иначе за двадцатью администраторами
    // с тем же именем волонтёра не найти.
    adminApi.getUsers(0, SEARCH_FETCH, query, undefined, true)
      .then(r => {
        if (!alive) return;
        setFound((r.Items ?? []).filter(u => u.role !== 'Admin' && u.id !== me?.id).slice(0, SEARCH_SHOW));
        setSearchFailed(false);
      })
      .catch(() => { if (alive) { setFound([]); setSearchFailed(true); } });
    return () => { alive = false; };
  }, [query, me?.id, searchAttempt]);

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
          {shown !== null && (searchFailed ? (
            <p role="alert" className="text-xs text-danger-700">
              Не удалось выполнить поиск. <button type="button" className="underline" onClick={() => setSearchAttempt(n => n + 1)}>Повторить</button>
            </p>
          ) : shown.length === 0 ? (
            <p className="text-xs text-ink-400">Никого не нашлось. Администраторы и заблокированные в поиск не попадают.</p>
          ) : (
            <ul className="divide-y divide-line rounded-control border border-line" aria-label="Найденные люди">
              {shown.map(u => (
                <li key={u.id}>
                  <button type="button" onClick={() => choose(u)} className="w-full px-3 py-2 text-left hover:bg-surface-2">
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
          {!full && <SectionChecklist chosen={sections} onChange={setSections} allowRights={isSystemAdmin} />}
          {isSystemAdmin && (
            <label className="flex items-start gap-2 text-sm text-ink-700">
              <input type="radio" name="grant-level" checked={full} onChange={() => setFull(true)} className="mt-1" />
              <span><span className="font-medium">Главный администратор</span> — полный доступ</span>
            </label>
          )}
          {error && <p role="alert" className="text-xs text-danger-700">{error}</p>}
          <Button onClick={() => void save()} loading={busy} disabled={!full && sections.length === 0}>Выдать права</Button>
        </div>
      )}
    </section>
  );
}
