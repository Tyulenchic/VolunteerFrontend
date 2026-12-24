import { useImperativeHandle, useRef, useState, type Ref } from 'react';
import { Link } from 'react-router-dom';
import { adminApi } from '../../api/admin';
import { useNotification } from '../../context/NotificationContext';
import { adminErrorMessage } from '../../utils/adminErrors';
import { useApiError } from '../../hooks/useApiError';
import { useCloseGuard } from '../../hooks/useCloseGuard';
import { FormError } from '../../components/ui/FormError';
import { Modal } from '../../components/Modal';
import { DossierExportButtons } from '../../components/DossierExportButtons';
import { DossierModal } from '../../components/admin/DossierModal';
import { AccountRecoveryPanel } from '../../components/admin/AccountRecoveryPanel';
import { EmailSupportPanel } from '../../components/admin/EmailSupportPanel';
import { AdminAccessPanel } from '../../components/admin/AdminAccessPanel';
import { AdminRightsTab } from '../../components/admin/AdminRightsTab';
import { RoleAssignPanel } from '../../components/admin/RoleAssignPanel';
import { adminRoleLabel, isProtectedAdmin } from '../../utils/adminSections';
import { useAuth } from '../../context/AuthContext';
import { useConfirm } from '../../components/ui/ConfirmDialog';
import { ActionMenu } from '../../components/ui/ActionMenu';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ColumnsToggle } from '../../components/ui/ColumnsToggle';
import { useHiddenColumns, type ColumnDef } from '../../hooks/useHiddenColumns';
import { EmptyState, ErrorState } from '../../components/ui/PageStates';
import { useDebounced } from '../../hooks/useListHelpers';
import { useAdminList } from '../../hooks/useAdminList';
import { useSelection } from '../../hooks/useSelection';
import { useBulkAction } from '../../hooks/useBulkAction';
import { useWindowedRows } from '../../hooks/useWindowedRows';
import { BulkBar, ListFooter, RowSelect, Spacer, allows, selectedOf, selectedRowCls, type BulkAction } from '../../components/ui/BulkSelect';
import { Segmented } from '../../components/ui/Segmented';
import { ListSkeleton } from '../../components/ui/Skeleton';
import { StatusBadge, type Tone } from '../../components/ui/StatusBadge';
import { PageHeader } from '../../components/ui/PageHeader';
import { SearchInput } from '../../components/ui/Input';
import type { AdminUserDetailDto, AdminUserListItemDto } from '../../types/admin';

const USER_SORTS = {
  newest: { label: 'Сначала новые', sort: 'createdAt', order: 'desc' },
  oldest: { label: 'Сначала давние', sort: 'createdAt', order: 'asc' },
  name: { label: 'По фамилии', sort: 'name', order: 'asc' },
  email: { label: 'По email', sort: 'email', order: 'asc' },
  lastLogin: { label: 'По последнему входу', sort: 'lastLoginAt', order: 'desc' },
} as const satisfies Record<string, { label: string; sort: string; order: 'asc' | 'desc' }>;
type UserSort = keyof typeof USER_SORTS;

const USER_COLUMNS: ColumnDef[] = [
  { key: 'user', label: 'Пользователь' },
  { key: 'role', label: 'Роль' },
  { key: 'status', label: 'Статус' },
  { key: 'createdAt', label: 'Регистрация' },
  { key: 'activity', label: 'Активность' },
];

/** Состояние учётной записи: заблокирована, почта не подтверждена (вход невозможен, в публичных списках нет) или всё в порядке. */
const accountStatus = (u: { isActive: boolean; emailConfirmed?: boolean }): { label: string; tone: Tone } =>
  !u.isActive ? { label: 'Заблокирован', tone: 'error' }
    : u.emailConfirmed === false ? { label: 'Почта не подтверждена', tone: 'pending' }
    : { label: 'Почта подтверждена', tone: 'success' };

const ROLE_LABEL: Record<string, string> = {
  Volunteer: 'Волонтёр',
  Organizer: 'Организатор',
  Admin: 'Администратор',
};

const ROLE_TONE: Record<string, Tone> = {
  Volunteer: 'neutral',
  Organizer: 'brand',
  Admin: 'brand',
};

interface UserDetailModalProps {
  user: AdminUserDetailDto;
  onClose: () => void;
  onRefresh: () => void;
  /** Набрано ли что-то в окне (основание, новый email, причина блокировки): об этом спрашивают перед закрытием. */
  dirtyRef?: Ref<() => boolean>;
}

function UserDetailModal({ user, onClose, onRefresh, dirtyRef }: UserDetailModalProps) {
  const { notify } = useNotification();
  const { error, setError } = useApiError();
  const { user: me, isSystemAdmin, canUse } = useAuth();
  const confirm = useConfirm();
  // Владелец «Прав» меняет права и роли, но не главным администраторам и не другим владельцам «Прав» (сервер: 403).
  const rightsOwner = canUse('rights');
  // undefined — сервер не прислал разделы (их видят только главный администратор и владелец «Прав»): права неизвестны.
  const [sections, setSections] = useState<string[] | null | undefined>(user.adminSections);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showDossier, setShowDossier] = useState(false);
  const [blockReason, setBlockReason] = useState('');
  const emailDirty = useRef<boolean>(null);
  const recoveryDirty = useRef<boolean>(null);
  useImperativeHandle(dirtyRef, () => () => blockReason.trim() !== '' || !!emailDirty.current || !!recoveryDirty.current, [blockReason]);

  // Пустые части имени (null или '') пропускаем, чтобы не получить «null null».
  const name = [user.firstName, user.lastName].filter(Boolean).join(' ').trim() || user.email.split('@')[0];

  const do_ = async (key: string, fn: () => Promise<void>, msg: string, ask?: { title: string; message: string; confirmLabel: string; danger?: boolean }) => {
    if (actionLoading) return;
    if (ask && !(await confirm(ask))) return;
    setActionLoading(key);
    try {
      await fn();
      notify(msg);
      onRefresh();
      onClose();
    } catch (err) {
      setError(adminErrorMessage(err, 'Не удалось выполнить действие'));
    } finally {
      setActionLoading(null);
    }
  };

  return (
      <div className="space-y-5">
        {/* Avatar + name */}
        <div className="flex items-center gap-4 p-4 bg-surface-2 rounded-xl">
          <Avatar name={name} src={user.avatarUrl} size="lg" square className="border-2 border-line-strong" />
          <div className="min-w-0">
            <p className="text-ink-900 text-lg font-bold break-words">{name}</p>
            <p className="text-ink-500 text-sm break-words">{user.email}</p>
            <div className="flex flex-wrap items-center gap-2 mt-1">
            <StatusBadge tone={ROLE_TONE[user.role] ?? 'neutral'}>{user.role === 'Admin' && sections !== undefined ? adminRoleLabel(sections) : ROLE_LABEL[user.role]}</StatusBadge>
              <StatusBadge tone={accountStatus(user).tone}>{accountStatus(user).label}</StatusBadge>
            </div>
          </div>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 gap-3">
          <div className="p-3 bg-surface-2 rounded-lg">
            <p className="text-ink-500 text-xs">Заявки</p>
            <p className="text-ink-900 text-lg font-bold">{user.participationsCount}</p>
          </div>
          <div className="p-3 bg-surface-2 rounded-lg">
            <p className="text-ink-500 text-xs">Посещено мероприятий</p>
            <p className="text-ink-900 text-lg font-bold">{user.attendedEventsCount}</p>
          </div>
          {user.organizedEventsCount > 0 && (
              <div className="p-3 bg-surface-2 rounded-lg col-span-2">
                <p className="text-ink-500 text-xs">Организовано мероприятий</p>
                <p className="text-ink-900 text-lg font-bold">{user.organizedEventsCount}</p>
              </div>
          )}
        </div>

        {/* Bio */}
        {user.bio && (
            <div>
              <p className="text-ink-500 text-xs mb-1">О себе</p>
              <p className="text-ink-700 text-sm line-clamp-3">{user.bio}</p>
            </div>
        )}

        {/* Dates */}
        <div className="border-t border-line-strong pt-3 text-xs text-ink-400 space-y-1">
          <p>
            Регистрация: <span className="text-ink-700">{new Date(user.createdAt).toLocaleDateString('ru-RU')}</span>
          </p>
          {user.updatedAt && (
              <p>
                Обновлено: <span className="text-ink-700">{new Date(user.updatedAt).toLocaleDateString('ru-RU')}</span>
              </p>
          )}
        </div>

        {/* Досье */}
        <div className="border-t border-line-strong pt-4 space-y-3">
          <Button variant="secondary" onClick={() => setShowDossier(true)}>
            <i className="fas fa-id-card" aria-hidden /> Открыть досье
          </Button>
          <p className="text-ink-500 text-xs mb-2">Скачать досье пользователя</p>
          <DossierExportButtons onExport={(f) => adminApi.exportUserDossier(user.id, f)} />
        </div>
        {showDossier && <DossierModal userId={user.id} onClose={() => setShowDossier(false)} />}

        {/* Системные действия (почта, восстановление доступа, роли, удаление) — только системному администратору. */}
        {!user.isDeleted && isSystemAdmin && (
          <EmailSupportPanel dirtyRef={emailDirty} userId={user.id} emailConfirmed={user.emailConfirmed !== false} onDone={() => { onRefresh(); onClose(); }} />
        )}

        {user.role === 'Admin' && !user.isDeleted && user.id !== me?.id && sections !== undefined && (isSystemAdmin || (rightsOwner && !isProtectedAdmin(sections))) && (
          <AdminAccessPanel userId={user.id} initial={sections} onSaved={setSections} isSystemAdmin={isSystemAdmin} />
        )}

        {/* Роль: организатор с организацией или администратор с полным доступом либо ограниченными правами. */}
        {!user.isDeleted && user.isActive && user.id !== me?.id
          && (isSystemAdmin || (rightsOwner && (user.role !== 'Admin' || (sections !== undefined && !isProtectedAdmin(sections))))) && (
          <RoleAssignPanel userId={user.id} name={name} role={user.role} isSystemAdmin={isSystemAdmin} onDone={() => { onRefresh(); onClose(); }} />
        )}

        {!user.isDeleted && isSystemAdmin && user.id !== me?.id && (
          <AccountRecoveryPanel dirtyRef={recoveryDirty} userId={user.id} email={user.email} isActive={user.isActive} onDone={() => { onRefresh(); onClose(); }} />
        )}

        {/* Actions */}
        <div className="border-t border-line-strong pt-4 space-y-2 flex flex-col">
          <Link to={`/users/${user.id}`} target="_blank" rel="noopener noreferrer" className="btn btn-secondary no-underline">
            <i className="fas fa-arrow-up-right-from-square text-xs" aria-hidden /> Открыть профиль на сайте
          </Link>
          {user.isActive && (
            <div>
              <label htmlFor="block-reason" className="block text-[13px] font-medium text-ink-700 mb-1.5">Причина блокировки (необязательно)</label>
              <textarea id="block-reason" value={blockReason} onChange={e => setBlockReason(e.target.value)} rows={2} maxLength={1000}
                aria-describedby="block-reason-hint" className="w-full px-3 py-2 text-sm bg-surface-2 border border-line-strong rounded-lg" />
              <p id="block-reason-hint" className="text-xs text-ink-400 mt-1">Пользователь получит письмо и увидит при входе: «Вы были заблокированы за несоблюдение правил сообщества». Если укажете причину, она добавится к этому тексту.</p>
            </div>
          )}
          <FormError>{error}</FormError>
          {user.isActive ? (
              <button
                  onClick={() =>
                      do_(
                          'block',
                          () => adminApi.blockUser(user.id, blockReason),
                          'Пользователь заблокирован',
                          { title: 'Заблокировать пользователя?', message: `${name} не сможет войти, все его входы завершатся. Разблокировать можно здесь же.`, confirmLabel: 'Заблокировать' }
                      )
                  }
                  disabled={actionLoading !== null}
                  className="btn btn-danger"
              >
                {actionLoading === 'block' ? 'Загрузка...' : 'Заблокировать'}
              </button>
          ) : (
              <button
                  onClick={() =>
                      do_(
                          'unblock',
                          () => adminApi.unblockUser(user.id),
                          'Пользователь разблокирован'
                      )
                  }
                  disabled={actionLoading !== null}
                  className="btn btn-success"
              >
                {actionLoading === 'unblock' ? 'Загрузка...' : 'Разблокировать'}
              </button>
          )}

           <div className="space-y-2">
             {user.role === 'Organizer' && !user.isDeleted && (isSystemAdmin || rightsOwner) && user.id !== me?.id && (
                 <button
                     onClick={() =>
                         do_(
                             'role-organizer-revoke',
                             () => adminApi.changeUserRole(user.id, 'Volunteer'),
                             'Роль организатора снята',
                             { title: 'Снять роль организатора?', message: `${name} станет волонтёром и перестанет быть организатором во всех организациях.`, confirmLabel: 'Снять роль', danger: true }
                         )
                     }
                     disabled={actionLoading !== null}
                     className="btn btn-danger w-full"
                 >
                   {actionLoading === 'role-organizer-revoke' ? 'Загрузка...' : 'Снять роль организатора'}
                 </button>
             )}

             {user.role === 'Admin' && !user.isDeleted && isSystemAdmin && user.id !== me?.id && (
                 <button
                     onClick={() =>
                         do_(
                             'role-revoke',
                             () => adminApi.changeUserRole(user.id, 'Volunteer'),
                             'Права администратора сняты',
                             { title: 'Снять права администратора?', message: `${name} потеряет доступ к админ-панели и станет волонтёром. Права организатора в организациях тоже будут сняты.`, confirmLabel: 'Снять права', danger: true }
                         )
                     }
                     disabled={actionLoading !== null}
                     className="btn btn-danger w-full"
                 >
                   {actionLoading === 'role-revoke' ? 'Загрузка...' : 'Снять права администратора'}
                 </button>
             )}

           </div>

           {isSystemAdmin && (
           <button
               onClick={() => setShowDeleteConfirm(true)}
               disabled={actionLoading !== null}
               className="btn btn-danger"
           >
             <i className="fas fa-trash-alt" />Удалить пользователя
           </button>
           )}

           {isSystemAdmin && showDeleteConfirm && (
               <div className="p-3 bg-danger-100 border border-danger-200 rounded-lg text-sm text-danger-700 space-y-2">
                 <p>Вы уверены? Это действие необратимо.</p>
                 <div className="flex gap-2">
                   <button
                       onClick={() =>
                           do_(
                               'delete',
                               () => adminApi.deleteUser(user.id),
                               'Пользователь удалён'
                           )
                       }
                       disabled={actionLoading !== null}
                       className="btn btn-danger btn-sm flex-1"
                   >
                     {actionLoading === 'delete' ? 'Удаление...' : 'Да, удалить'}
                   </button>
                   <button
                       onClick={() => setShowDeleteConfirm(false)}
                       className="btn btn-secondary btn-sm flex-1"
                   >
                     Отменить
                   </button>
                 </div>
               </div>
           )}

           <button
               onClick={onClose}
               className="btn btn-secondary"
           >
             Закрыть
           </button>
        </div>
      </div>
  );
}

/**
 * «Пользователи»: список людей и, у главного администратора, вкладка «Права» — кому какие права в админ-панели.
 */
export function AdminUsersPage() {
  const { isSystemAdmin, canUse } = useAuth();
  // Вкладку видят главный администратор и тот, кому он выдал раздел «Права».
  const rightsTab = isSystemAdmin || canUse('rights');
  const [tab, setTab] = useState<'users' | 'rights'>('users');
  const showRights = rightsTab && tab === 'rights';
  return (
    <div className="space-y-5">
      <PageHeader title="Пользователи" description={showRights
        ? 'Кому какие права в админ-панели: модератор, аналитик, контент-администратор, координатор или полный доступ.'
        : 'Поиск, роли и блокировка учётных записей. Импорт и экспорт — в разделе «База данных».'} />
      {rightsTab && (
        <Segmented<'users' | 'rights'> label="Вкладка" value={tab} onChange={setTab}
          options={[{ value: 'users', label: 'Все пользователи' }, { value: 'rights', label: 'Права' }]} />
      )}
      {showRights ? <AdminRightsTab /> : <UsersList />}
    </div>
  );
}

function UsersList() {
  const { user: me, isSystemAdmin } = useAuth();
  const confirm = useConfirm();
  const { notify } = useNotification();
  const [searchInput, setSearchInput] = useState('');
  const search = useDebounced(searchInput);
  const [role, setRole] = useState<string>('');
  const [isActive, setIsActive] = useState<boolean | null>(null);
  const [unconfirmedOnly, setUnconfirmedOnly] = useState(false);
  const [sort, setSort] = useState<UserSort>('newest');
  const [selectedUser, setSelectedUser] = useState<AdminUserDetailDto | null>(null);
  const userDirty = useRef<() => boolean>(null);
  const closeUser = useCloseGuard(() => !!userDirty.current?.(), () => setSelectedUser(null));
  // Сортировка входит в ключ: «все результаты» не меняются от порядка, но страницы и выделение начинаются заново.
  const filterKey = `${search}|${role}|${isActive}|${unconfirmedOnly}|${sort}`;
  const list = useAdminList<AdminUserListItemDto>({
    listKey: 'users', filterKey, getId: u => u.id,
    fetchPage: (skip, take) => adminApi.getUsers(skip, take, search, role || undefined, isActive ?? undefined, unconfirmedOnly ? false : undefined, USER_SORTS[sort].sort, USER_SORTS[sort].order)
      .then(r => ({ items: r.Items || [], total: r.Total || 0 })),
  });
  const { items: users, loading, failed, reload: load } = list;
  const selection = useSelection(filterKey, list.total);
  const bulk = useBulkAction('users', selection, list);
  const [windowRef, windowed] = useWindowedRows<HTMLTableSectionElement>(users.length, { enabled: list.all, estimate: 65 });

  const openDetail = async (userId: string) => {
    try {
      const user = await adminApi.getUserDetail(userId);
      setSelectedUser(user);
    } catch (e) {
      console.error('Error loading user detail:', e);
      notify('Не удалось загрузить профиль пользователя', 'error');
    }
  };

  const removeUser = async (user: AdminUserListItemDto) => {
    if (!(await confirm({ title: 'Удалить пользователя?', message: `Это удалит пользователя ${user.fullName}. Действие нельзя отменить.`, confirmLabel: 'Удалить' }))) return;
    try {
      await adminApi.deleteUser(user.id);
      load();
    } catch (e) {
      console.error('Error deleting user:', e);
      notify(adminErrorMessage(e, 'Не удалось удалить пользователя'), 'error');
    }
  };

  const cols = useHiddenColumns('adminUsers', USER_COLUMNS);
  const { shown } = cols;
  const colSpan = cols.shownCount + 1 + (selection.isSelectionMode ? 1 : 0);
  const statusValue = isActive === null ? 'all' : isActive ? 'active' : 'blocked';
  const filtered = !!(searchInput || role || isActive !== null || unconfirmedOnly);
  const resetFilters = () => { setSearchInput(''); setRole(''); setIsActive(null); setUnconfirmedOnly(false); };
  // Свою учётную запись выбрать нельзя; администраторов — только системному администратору (те же правила на сервере).
  const canSelect = (u: AdminUserListItemDto) => u.id !== me?.id && (isSystemAdmin || u.role !== 'Admin');
  const sel = selectedOf(selection, list, u => u.id);
  const bulkActions: BulkAction[] = [
    { key: 'block', group: 'status', label: 'Заблокировать', icon: 'fa-lock', danger: true, hidden: !allows(sel, u => u.isActive), onRun: () => bulk.run({ action: 'block', title: 'Заблокировать пользователей?', message: 'Они не смогут войти, их входы завершатся, каждый получит письмо. Ваша учётная запись будет пропущена.', confirmLabel: 'Заблокировать', danger: true, doneLabel: 'Заблокировано' }) },
    { key: 'unblock', group: 'status', label: 'Разблокировать', icon: 'fa-lock-open', hidden: !allows(sel, u => !u.isActive), onRun: () => bulk.run({ action: 'unblock', title: 'Разблокировать пользователей?', message: 'Они снова смогут входить на сайт.', confirmLabel: 'Разблокировать', doneLabel: 'Разблокировано' }) },
    { key: 'delete', label: 'Удалить', icon: 'fa-trash', danger: true, hidden: !isSystemAdmin, onRun: () => bulk.run({ action: 'delete', title: 'Удалить пользователей?', message: 'Учётные записи будут удалены без возможности восстановления. Ваша учётная запись будет пропущена.', confirmLabel: 'Удалить', danger: true, doneLabel: 'Удалено' }) },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <SearchInput label="Поиск пользователя" placeholder="Имя или email…" value={searchInput} onChange={setSearchInput} />
        <Segmented label="Роль" value={role} onChange={setRole}
          options={[{ value: '', label: 'Все' }, { value: 'Volunteer', label: 'Волонтёры' }, { value: 'Organizer', label: 'Организаторы' }, { value: 'Admin', label: 'Админы' }]} />
        {isSystemAdmin && (
          <Link to="/admin/volunteers" className="btn btn-secondary no-underline">
            <i className="fas fa-address-book" aria-hidden /> База волонтёров
          </Link>
        )}
        <Segmented label="Статус" value={statusValue} onChange={v => setIsActive(v === 'all' ? null : v === 'active')}
          options={[{ value: 'all', label: 'Любой' }, { value: 'active', label: 'Не заблокированные' }, { value: 'blocked', label: 'Заблокированные' }]} />
        <label className="inline-flex items-center gap-2 text-sm text-ink-700">
          <input type="checkbox" checked={unconfirmedOnly} onChange={e => setUnconfirmedOnly(e.target.checked)} />
          Почта не подтверждена
        </label>
        <select aria-label="Сортировка" value={sort} onChange={e => setSort(e.target.value as UserSort)} className="px-3 py-2 text-sm">
          {(Object.keys(USER_SORTS) as UserSort[]).map(key => <option key={key} value={key}>{USER_SORTS[key].label}</option>)}
        </select>
        <div className="ml-auto"><ColumnsToggle state={cols} /></div>
      </div>

      <Card className="overflow-clip">
        {!failed && (users.length > 0 || selection.isSelectionMode) && <BulkBar selection={selection} pageIds={users.filter(canSelect).map(u => u.id)} list={list} actions={bulkActions} busy={bulk.busy} />}
        {loading && users.length === 0 ? (
          <ListSkeleton rows={8} />
        ) : failed ? (
          <ErrorState message="Не удалось загрузить пользователей" onRetry={load} />
        ) : users.length === 0 ? (
          <EmptyState icon="fa-users"
            title={filtered ? 'Пользователи не найдены' : 'Пользователей пока нет'}
            hint={filtered ? 'Проверьте написание или сбросьте фильтры.' : 'Зарегистрированные пользователи появятся здесь.'}
            action={filtered ? <Button variant="secondary" size="sm" onClick={resetFilters}>Сбросить фильтры</Button> : undefined} />
        ) : (
          <div className={`relative overflow-x-auto scroll-soft transition-opacity ${loading ? 'opacity-60' : ''}`}>
            <table className="rtable w-full text-sm">
              <thead>
                <tr>
                  {selection.isSelectionMode && <th className="pl-4 pr-0 w-8"><span className="sr-only">Выбор</span></th>}
                  {shown('user') && <th className="px-4 text-left">Пользователь</th>}
                  {shown('role') && <th className="px-4 text-left">Роль</th>}
                  {shown('status') && <th className="px-4 text-left">Статус</th>}
                  {shown('createdAt') && <th className="px-4 text-left hidden md:table-cell">Регистрация</th>}
                  {shown('activity') && <th className="px-4 text-left hidden 2xl:table-cell">Активность</th>}
                  <th className="px-4 text-right w-px whitespace-nowrap"><span className="sr-only">Действия</span></th>
                </tr>
              </thead>
              <tbody ref={windowRef} className="divide-y divide-line">
                <Spacer as="tr" colSpan={colSpan} height={windowed.padTop} />
                {users.slice(windowed.start, windowed.end).map(user => (
                  <tr key={user.id} className={selectedRowCls(canSelect(user) && selection.isSelected(user.id))}>
                    {selection.isSelectionMode && <td className="pl-4 pr-0 py-3"><RowSelect selection={selection} id={user.id} label={user.fullName || user.email} disabled={!canSelect(user)} /></td>}
                    {shown('user') && <td className="px-4 py-3 rt-grow">
                      <div className="flex items-center gap-3 min-w-0">
                        <Avatar name={user.fullName || user.email} src={user.avatarUrl} size="md" />
                        <div className="min-w-0">
                          <button type="button" onClick={() => openDetail(user.id)} className="block text-left font-medium text-ink-900 hover:text-brand-700 truncate max-w-[12rem] sm:max-w-[16rem]">{user.fullName || '—'}</button>
                          <p className="meta truncate max-w-[12rem] sm:max-w-[16rem]">{user.email}</p>
                        </div>
                      </div>
                    </td>}
                    {shown('role') && <td className="px-4 py-3"><StatusBadge tone={ROLE_TONE[user.role] ?? 'neutral'}>{user.role === 'Admin' && user.adminSections !== undefined ? adminRoleLabel(user.adminSections) : ROLE_LABEL[user.role] ?? user.role}</StatusBadge></td>}
                    {shown('status') && <td className="px-4 py-3"><StatusBadge tone={accountStatus(user).tone}>{accountStatus(user).label}</StatusBadge></td>}
                    {shown('createdAt') && <td className="px-4 py-3 hidden md:table-cell text-ink-500 whitespace-nowrap">{new Date(user.createdAt).toLocaleDateString('ru-RU')}</td>}
                    {shown('activity') && <td className="px-4 py-3 hidden 2xl:table-cell meta whitespace-nowrap">заявок {user.participationsCount} · посещено {user.attendedEventsCount} · вход: {user.lastLoginAt ? new Date(user.lastLoginAt).toLocaleDateString('ru-RU') : 'не входил'}</td>}
                    <td className="px-4 py-3 rt-end">
                      <div className="flex items-center justify-end gap-1">
                        <Button variant="secondary" size="sm" onClick={() => openDetail(user.id)}>Профиль</Button>
                        {isSystemAdmin && <ActionMenu label={`Действия: ${user.fullName}`} actions={[{ label: 'Удалить', icon: 'fa-trash', danger: true, onSelect: () => removeUser(user) }]} />}
                      </div>
                    </td>
                  </tr>
                ))}
                <Spacer as="tr" colSpan={colSpan} height={windowed.padBottom} />
              </tbody>
            </table>
          </div>
        )}
        <ListFooter list={list} />
      </Card>


      {selectedUser && (
        <Modal title="Информация о пользователе" isOpen={!!selectedUser} onClose={closeUser}>
          <UserDetailModal dirtyRef={userDirty} user={selectedUser} onClose={() => setSelectedUser(null)} onRefresh={load} />
        </Modal>
      )}
    </div>
  );
}
