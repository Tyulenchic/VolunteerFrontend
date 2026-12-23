import { useEffect, useState } from 'react';
import { adminApi } from '../../api/admin';
import { organizationsApi } from '../../api/organizations';
import { useNotification } from '../../context/NotificationContext';
import { useConfirm } from '../ui/ConfirmDialog';
import { Button } from '../ui/Button';
import { SearchInput } from '../ui/Input';
import { useDebounced } from '../../hooks/useListHelpers';
import { adminErrorMessage } from '../../utils/adminErrors';
import { ADMIN_ROLE_PRESETS, ADMIN_SECTIONS, adminRoleLabel, orderedSections } from '../../utils/adminSections';
import { SectionChecklist } from './SectionChecklist';
import type { OrganizationListItem } from '../../types/organization';

type Role = 'Volunteer' | 'Organizer' | 'Admin';
type Target = 'organizer' | 'admin';

interface Props {
  userId: string;
  name: string;
  role: Role;
  onDone: () => void;
  /** Главный администратор может выдать полный доступ и раздел «Права»; владелец «Прав» — нет (сервер: 403). */
  isSystemAdmin?: boolean;
}

/**
 * Назначение роли из раздела «Пользователи»: организатор (роль выдаётся вместе с организацией, как в разделе
 * «Организации») или администратор — с полным доступом либо с ограниченными правами (готовый набор или свои галочки).
 * Права уже назначенного администратора меняются в «Правах в админ-панели», поэтому ему здесь доступен только перевод
 * в организаторы. Панель видят главный администратор и владелец раздела «Права», и не для себя.
 */
export function RoleAssignPanel({ userId, name, role, onDone, isSystemAdmin = true }: Props) {
  const { notify } = useNotification();
  const confirm = useConfirm();
  const [target, setTarget] = useState<Target | null>(null);
  const [full, setFull] = useState(false);
  const [sections, setSections] = useState<string[]>(orderedSections(ADMIN_ROLE_PRESETS[0].sections));
  const [orgSearch, setOrgSearch] = useState('');
  const query = useDebounced(orgSearch.trim(), 300);
  const [orgs, setOrgs] = useState<OrganizationListItem[] | null>(null);
  // Список не загрузился — это ошибка с «Повторить», а не «организаций нет».
  const [orgsFailed, setOrgsFailed] = useState(false);
  const [orgsAttempt, setOrgsAttempt] = useState(0);
  const [orgId, setOrgId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (target !== 'organizer') return;
    let alive = true;
    organizationsApi.list({ search: query || undefined, take: 30 })
      .then(page => { if (alive) { setOrgs(page.items.filter(o => o.isActive)); setOrgsFailed(false); } })
      .catch(() => { if (alive) { setOrgs([]); setOrgsFailed(true); } });
    return () => { alive = false; };
  }, [target, query, orgsAttempt]);

  const org = orgs?.find(o => o.id === orgId);
  const canSave = target === 'organizer' ? !!org : target === 'admin';

  const save = async () => {
    if (!target || busy) return;
    const ask = target === 'organizer'
      ? {
          title: role === 'Organizer' ? 'Добавить в организацию?' : 'Сделать организатором?',
          message: `${name} станет организатором организации «${org?.name}».${role === 'Admin' ? ' Доступ к админ-панели будет снят.' : ''}`,
          confirmLabel: role === 'Organizer' ? 'Добавить' : 'Сделать организатором',
        }
      : {
          title: 'Сделать администратором?',
          message: full
            ? `${name} получит полный доступ к админ-панели: пользователям, ролям, базе данных и журналу.`
            : `${name} получит роль «${adminRoleLabel(sections)}» и увидит только разделы: ${ADMIN_SECTIONS.filter(s => sections.includes(s.key)).map(s => s.label).join(', ') || 'нет'}.`,
          confirmLabel: 'Сделать администратором',
        };
    if (!(await confirm(ask))) return;
    setBusy(true);
    setError(null);
    try {
      if (target === 'organizer') {
        await adminApi.changeUserRole(userId, 'Organizer', { organizationId: orgId });
        notify(`${name} — организатор «${org?.name}»`);
      } else {
        await adminApi.changeUserRole(userId, 'Admin', { adminSections: full ? null : orderedSections(sections) });
        notify(full ? 'Роль изменена на Главный администратор' : `Роль изменена: ${adminRoleLabel(sections)}`);
      }
      onDone();
    } catch (e) {
      setError(adminErrorMessage(e, 'Не удалось изменить роль. Попробуйте ещё раз.'));
    } finally {
      setBusy(false);
    }
  };

  const radio = (value: Target, title: string, hint: string) => (
    <label className="flex items-start gap-2 text-sm text-ink-700">
      <input type="radio" name={`role-${userId}`} checked={target === value} onChange={() => setTarget(value)} className="mt-1" />
      <span><span className="font-medium">{title}</span> — {hint}</span>
    </label>
  );

  return (
    <fieldset className="border-t border-line-strong pt-4 space-y-3">
      <legend className="text-[13px] font-semibold text-ink-900 pt-1">{role === 'Admin' ? 'Перевести в организаторы' : 'Назначить роль'}</legend>
      {role === 'Organizer'
        ? radio('organizer', 'Организатор ещё одной организации', 'выберите организацию')
        : radio('organizer', 'Организатор', 'ведёт мероприятия и участников выбранной организации')}
      {role !== 'Admin' && radio('admin', 'Администратор', 'полный доступ или только нужные разделы панели')}

      {target === 'organizer' && (
        <div className="space-y-2 pl-6">
          <SearchInput value={orgSearch} onChange={setOrgSearch} label="Поиск организации" placeholder="Название организации" />
          {orgs === null ? (
            <p className="text-xs text-ink-400">Загрузка организаций…</p>
          ) : orgsFailed ? (
            <p role="alert" className="text-xs text-danger-700">
              Не удалось загрузить организации. <button type="button" className="underline" onClick={() => { setOrgs(null); setOrgsAttempt(n => n + 1); }}>Повторить</button>
            </p>
          ) : orgs.length === 0 ? (
            <p className="text-xs text-ink-400">Активных организаций не найдено.</p>
          ) : (
            <select aria-label="Организация" value={orgId} onChange={e => setOrgId(e.target.value)} className="w-full px-3 py-2 text-sm">
              <option value="">Выберите организацию</option>
              {orgs.map(o => <option key={o.id} value={o.id}>{o.name}{o.city ? ` · ${o.city}` : ''}</option>)}
            </select>
          )}
        </div>
      )}

      {target === 'admin' && (
        <div className="space-y-3 pl-6">
          <label className="flex items-start gap-2 text-sm text-ink-700">
            <input type="radio" name={`admin-level-${userId}`} checked={!full} onChange={() => setFull(false)} className="mt-1" />
            <span><span className="font-medium">Ограниченные права</span> — только отмеченные разделы, без системных страниц, ролей и удаления аккаунтов</span>
          </label>
          {!full && <SectionChecklist chosen={sections} onChange={setSections} allowRights={isSystemAdmin} />}
          {isSystemAdmin && (
            <label className="flex items-start gap-2 text-sm text-ink-700">
              <input type="radio" name={`admin-level-${userId}`} checked={full} onChange={() => setFull(true)} className="mt-1" />
              <span><span className="font-medium">Главный администратор</span> — полный доступ</span>
            </label>
          )}
        </div>
      )}

      {error && <p role="alert" className="text-xs text-danger-700">{error}</p>}
      {target && <Button onClick={() => void save()} loading={busy} disabled={!canSave} full>Сохранить роль</Button>}
    </fieldset>
  );
}
