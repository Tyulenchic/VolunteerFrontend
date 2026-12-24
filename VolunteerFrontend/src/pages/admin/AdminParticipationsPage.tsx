import axios from 'axios';
import { useImperativeHandle, useRef, useState, type ReactElement, type Ref } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { adminApi } from '../../api/admin';
import { useNotification } from '../../context/NotificationContext';
import { adminErrorMessage } from '../../utils/adminErrors';
import { useCloseGuard } from '../../hooks/useCloseGuard';
import { Modal } from '../../components/Modal';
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
import { STATUS_TONE, StatusBadge } from '../../components/ui/StatusBadge';
import { PageHeader } from '../../components/ui/PageHeader';
import { SearchInput } from '../../components/ui/Input';
import type { AdminParticipationDto } from '../../types/admin';


const STATUS_LABEL: Record<string, string> = {
  Pending: 'Ожидает',
  Approved: 'Одобрена',
  Rejected: 'Отклонена',
  AttendanceConfirmed: 'Присутствовал',
  Withdrawn: 'Отозвана',
};


const PARTICIPATION_COLUMNS: ColumnDef[] = [
  { key: 'volunteer', label: 'Волонтёр' },
  { key: 'event', label: 'Мероприятие' },
  { key: 'createdAt', label: 'Подана' },
  { key: 'status', label: 'Статус' },
];

type ParticipationAction =
    | 'approve'
    | 'reject'
    | 'confirm-attendance'
    | 'reject-approved'
    | 'return-to-pending'
    | 'revoke-attendance';

// ==================== Иконки действий ====================

function CheckIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M20 6 9 17l-5-5" />
      </svg>
  );
}

function XIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M18 6 6 18M6 6l12 12" />
      </svg>
  );
}

function UserCheckIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="m16 11 2 2 4-4" />
      </svg>
  );
}

function UndoIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="9 14 4 9 9 4" />
        <path d="M20 20v-7a4 4 0 0 0-4-4H4" />
      </svg>
  );
}

function CommentIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
      </svg>
  );
}

// ==================== Конфигурация действий по статусам ====================
interface ActionConfig {
  label: string;
  Icon: (props: { className?: string }) => ReactElement;
  iconColorClass: string;
  modalTitle: string;
  confirmLabel: string;
  confirmColorClass: string;
  successMessage: string;
  call: (participationId: string, comment?: string) => Promise<any>;
}

const ACTION_CONFIG: Record<ParticipationAction, ActionConfig> = {
  approve: {
    label: 'Одобрить',
    Icon: CheckIcon,
    iconColorClass: 'text-success-700 hover:text-success-700 hover:bg-success-100',
    modalTitle: 'Одобрить заявку',
    confirmLabel: 'Одобрить',
    confirmColorClass: 'bg-success-600 hover:bg-success-700',
    successMessage: 'Заявка одобрена',
    call: (id, comment) => adminApi.approveParticipation(id, comment),
  },
  reject: {
    label: 'Отклонить',
    Icon: XIcon,
    iconColorClass: 'text-danger-700 hover:text-danger-700 hover:bg-danger-100',
    modalTitle: 'Отклонить заявку',
    confirmLabel: 'Отклонить',
    confirmColorClass: 'bg-danger-600 hover:bg-danger-700',
    successMessage: 'Заявка отклонена',
    call: (id, comment) => adminApi.rejectParticipation(id, comment),
  },
  'confirm-attendance': {
    label: 'Подтвердить присутствие',
    Icon: UserCheckIcon,
    iconColorClass: 'text-info-700 hover:text-info-700 hover:bg-info-100',
    modalTitle: 'Подтвердить присутствие',
    confirmLabel: 'Подтвердить',
    confirmColorClass: 'bg-info-600 hover:bg-info-700',
    successMessage: 'Присутствие подтверждено',
    call: (id, comment) => adminApi.confirmAttendance(id, comment),
  },
  'reject-approved': {
    label: 'Отклонить',
    Icon: XIcon,
    iconColorClass: 'text-danger-700 hover:text-danger-700 hover:bg-danger-100',
    modalTitle: 'Отклонить заявку',
    confirmLabel: 'Отклонить',
    confirmColorClass: 'bg-danger-600 hover:bg-danger-700',
    successMessage: 'Заявка отклонена',
    call: (id, comment) => adminApi.rejectApproved(id, comment),
  },
  'return-to-pending': {
    label: 'Вернуть на рассмотрение',
    Icon: UndoIcon,
    iconColorClass: 'text-warning-700 hover:text-warning-700 hover:bg-warning-100',
    modalTitle: 'Вернуть заявку на рассмотрение',
    confirmLabel: 'Вернуть',
    confirmColorClass: 'bg-warning-600 hover:bg-warning-700',
    successMessage: 'Заявка возвращена на рассмотрение',
    call: (id, comment) => adminApi.returnToPending(id, comment),
  },
  'revoke-attendance': {
    label: 'Отменить подтверждение присутствия',
    Icon: UndoIcon,
    iconColorClass: 'text-warning-700 hover:text-warning-700 hover:bg-warning-100',
    modalTitle: 'Отменить подтверждение присутствия',
    confirmLabel: 'Отменить',
    confirmColorClass: 'bg-warning-600 hover:bg-warning-700',
    successMessage: 'Подтверждение присутствия отменено',
    call: (id, comment) => adminApi.revokeAttendance(id, comment),
  },
};

// Какие переходы статуса доступны администратору для текущего статуса заявки
const STATUS_ACTIONS: Record<string, ParticipationAction[]> = {
  Pending: ['approve', 'reject'],
  Approved: ['confirm-attendance', 'reject-approved', 'return-to-pending'],
  Rejected: ['return-to-pending'],
  AttendanceConfirmed: ['revoke-attendance'],
};

interface ActionModalProps {
  participation: AdminParticipationDto;
  action: ParticipationAction;
  onClose: () => void;
  /** Есть ли несохранённый комментарий: окно спрашивает об этом перед закрытием. */
  dirtyRef?: Ref<boolean>;
  /** «Отмена»: в отличие от onClose, сначала спрашивает о несохранённом. */
  onCancel: () => void;
  onSuccess: () => void;
}

function ActionModal({ participation, action, onClose, onCancel, onSuccess, dirtyRef }: ActionModalProps) {
  const { notify } = useNotification();
  const [comment, setComment] = useState('');
  const [loading, setLoading] = useState(false);
  const dirty = comment.trim() !== '';
  useImperativeHandle(dirtyRef, () => dirty, [dirty]);
  const config = ACTION_CONFIG[action];
  // Одобренный участник мог быть в командах и задачах: после отклонения или возврата он из них выходит.
  const leavesTeams = (action === 'reject' || action === 'reject-approved' || action === 'return-to-pending')
    && (participation.status === 'Approved' || participation.status === 'AttendanceConfirmed');

  const handleAction = async () => {
    setLoading(true);
    try {
      await config.call(participation.id, comment || undefined);
      notify(config.successMessage);
      onSuccess();
      onClose();
    } catch (e) {
      console.error('Error performing action:', e);
      notify(adminErrorMessage(e, 'Не удалось выполнить действие'), 'error');
      // The application changed meanwhile (withdrawn by the volunteer, decided by another organizer): the list on screen is stale.
      // На 400 (неверные данные) окно остаётся: набранный комментарий можно исправить и отправить снова.
      const status = axios.isAxiosError(e) ? e.response?.status : undefined;
      if (status === 400) onSuccess();
      else if (status === 404 || status === 409) { onSuccess(); onClose(); }
    } finally {
      setLoading(false);
    }
  };

  return (
      <div className="space-y-4">
        <div>
          <p className="text-ink-500 text-sm mb-2">Пользователь</p>
          <p className="text-ink-900 font-medium">{participation.userName}</p>
          <p className="text-ink-400 text-xs">{participation.userEmail}</p>
          <Link to={`/users/${participation.userId}`} target="_blank" rel="noopener noreferrer" className="btn btn-secondary btn-sm mt-2 no-underline">
            <i className="far fa-user" />Открыть профиль волонтёра
          </Link>
        </div>

        <div>
          <p className="text-ink-500 text-sm mb-2">Мероприятие</p>
          <p className="text-ink-900 font-medium">{participation.eventTitle}</p>
        </div>

        {leavesTeams && (
          <p role="alert" className="rounded-control border border-warning-200 bg-warning-50 px-3 py-2 text-sm text-warning-700">
            <i className="fas fa-triangle-exclamation mr-1.5" aria-hidden />
            Точно {action === 'return-to-pending' ? 'вернуть заявку на рассмотрение' : 'отклонить заявку'}? {participation.userName} автоматически выйдет из команд и групп задач этого мероприятия.
          </p>
        )}

        <div>
          <label className="block text-[13px] font-medium text-ink-700 mb-1.5">Комментарий (опционально)</label>
          <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Добавьте комментарий..."
              className="w-full bg-surface-2 border border-line-strong rounded-lg px-3 py-2 text-ink-900 placeholder-ink-400 focus:outline-none focus:border-brand-500 resize-none"
              rows={4}
              maxLength={1000}
          />
        </div>

        <div className="flex gap-2">
          <button
              onClick={handleAction}
              disabled={loading}
              className={`flex-1 px-4 py-2 ${config.confirmColorClass} disabled:bg-ink-300 text-ink-900 font-medium rounded-lg transition`}
          >
            {loading ? 'Загрузка...' : config.confirmLabel}
          </button>
          <button
              onClick={onCancel}
              className="btn btn-secondary"
          >
            Отмена
          </button>
        </div>
      </div>
  );
}

// ==================== Модальное окно редактирования комментария ====================

interface CommentModalProps {
  participation: AdminParticipationDto;
  onClose: () => void;
  /** Есть ли несохранённый комментарий: окно спрашивает об этом перед закрытием. */
  dirtyRef?: Ref<boolean>;
  /** «Отмена»: в отличие от onClose, сначала спрашивает о несохранённом. */
  onCancel: () => void;
  onSuccess: () => void;
}

function CommentModal({ participation, onClose, onCancel, onSuccess, dirtyRef }: CommentModalProps) {
  const { notify } = useNotification();
  const [comment, setComment] = useState(participation.adminComment || '');
  const [loading, setLoading] = useState(false);
  const dirty = comment.trim() !== (participation.adminComment || '').trim();
  useImperativeHandle(dirtyRef, () => dirty, [dirty]);
  const hasComment = !!participation.adminComment;

  const handleSave = async () => {
    setLoading(true);
    try {
      const trimmed = comment.trim();
      if (trimmed) {
        if (hasComment) {
          await adminApi.updateParticipationComment(participation.id, trimmed);
        } else {
          await adminApi.addParticipationComment(participation.id, trimmed);
        }
      } else if (hasComment) {
        await adminApi.deleteParticipationComment(participation.id);
      } else {
        onClose();
        return;
      }
      notify('Комментарий сохранён');
      onSuccess();
      onClose();
    } catch (e) {
      console.error('Error saving comment:', e);
      notify(adminErrorMessage(e, 'Не удалось сохранить комментарий'), 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
      <div className="space-y-4">
        <div>
          <p className="text-ink-500 text-sm mb-2">Пользователь</p>
          <p className="text-ink-900 font-medium">{participation.userName}</p>
          <p className="text-ink-400 text-xs">{participation.userEmail}</p>
          <Link to={`/users/${participation.userId}`} target="_blank" rel="noopener noreferrer" className="btn btn-secondary btn-sm mt-2 no-underline">
            <i className="far fa-user" />Открыть профиль волонтёра
          </Link>
        </div>

        <div>
          <p className="text-ink-500 text-sm mb-2">Мероприятие</p>
          <p className="text-ink-900 font-medium">{participation.eventTitle}</p>
        </div>

        <div>
          <label className="block text-[13px] font-medium text-ink-700 mb-1.5">Комментарий администратора</label>
          <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Комментарий..."
              className="w-full bg-surface-2 border border-line-strong rounded-lg px-3 py-2 text-ink-900 placeholder-ink-400 focus:outline-none focus:border-brand-500 resize-none"
              rows={4}
              maxLength={1000}
          />
        </div>

        <div className="flex gap-2">
          <button
              onClick={handleSave}
              disabled={loading}
              className="btn btn-primary flex-1"
          >
            {loading ? 'Загрузка...' : 'Сохранить'}
          </button>
          <button
              onClick={onCancel}
              className="btn btn-secondary"
          >
            Отмена
          </button>
        </div>
      </div>
  );
}

export function AdminParticipationsPage() {
  const [searchInput, setSearchInput] = useState('');
  const search = useDebounced(searchInput);
  const [params, setParams] = useSearchParams();
  // Same default as before (all statuses); the dashboard links here with ?status=Pending.
  const status = params.get('status') ?? '';
  const setStatus = (v: string) => setParams({ status: v }, { replace: true });
  const filterKey = `${search}|${status}`;
  const list = useAdminList<AdminParticipationDto>({
    listKey: 'participations', filterKey, getId: p => p.id,
    fetchPage: (skip, take) => adminApi.getParticipations(skip, take, search || undefined, status || undefined).then(r => ({ items: r.Items || [], total: r.Total || 0 })),
  });
  const { items: participations, loading, failed, reload: load } = list;
  const selection = useSelection(filterKey, list.total);
  const bulk = useBulkAction('participations', selection, list);
  const [windowRef, windowed] = useWindowedRows<HTMLTableSectionElement>(participations.length, { enabled: list.all, estimate: 65 });
  const [actionModal, setActionModal] = useState<{ participation: AdminParticipationDto; action: ParticipationAction } | null>(null);
  const [commentModal, setCommentModal] = useState<AdminParticipationDto | null>(null);
  const dialogDirty = useRef<boolean>(null);
  const cancelAction = useCloseGuard(() => !!dialogDirty.current, () => setActionModal(null));
  const cancelComment = useCloseGuard(() => !!dialogDirty.current, () => setCommentModal(null));

  const cols = useHiddenColumns('adminParticipations', PARTICIPATION_COLUMNS);
  const { shown } = cols;
  const colSpan = cols.shownCount + 1 + (selection.isSelectionMode ? 1 : 0);

  // Отозванную заявку выбрать нельзя: с ней ничего сделать нельзя. Остальные — видны только переходы, подходящие
  // выбранным; сервер всё равно применит переход только к тем заявкам, для которых он допустим.
  const canSelect = (p: AdminParticipationDto) => p.status !== 'Withdrawn';
  const sel = selectedOf(selection, list, p => p.id);
  const has = (...st: string[]) => !allows(sel, p => st.includes(p.status));
  const bulkActions: BulkAction[] = [
    { key: 'approve', group: 'status', label: 'Одобрить', icon: 'fa-check', hidden: has('Pending'), onRun: () => bulk.run({ action: 'approve', title: 'Одобрить заявки?', message: 'Ожидающие заявки будут одобрены, волонтёры получат уведомления. Если мест не хватит, лишние будут пропущены.', confirmLabel: 'Одобрить', doneLabel: 'Одобрено' }) },
    { key: 'reject', group: 'status', label: 'Отклонить', icon: 'fa-xmark', danger: true, hidden: has('Pending', 'Approved'), onRun: () => bulk.run({ action: 'reject', title: 'Отклонить заявки?', message: 'Ожидающие и одобренные заявки будут отклонены, волонтёры получат уведомления. Одобренные участники автоматически выйдут из команд и групп задач мероприятия.', confirmLabel: 'Отклонить', danger: true, doneLabel: 'Отклонено' }) },
    { key: 'confirm-attendance', group: 'status', label: 'Подтвердить присутствие', icon: 'fa-user-check', hidden: has('Approved'), onRun: () => bulk.run({ action: 'confirm-attendance', title: 'Подтвердить присутствие?', message: 'Одобренные участники будут отмечены как присутствовавшие.', confirmLabel: 'Подтвердить', doneLabel: 'Присутствие подтверждено' }) },
    { key: 'return-to-pending', group: 'status', label: 'Вернуть на рассмотрение', icon: 'fa-rotate-left', hidden: has('Approved', 'Rejected'), onRun: () => bulk.run({ action: 'return-to-pending', title: 'Вернуть на рассмотрение?', message: 'Одобренные и отклонённые заявки снова будут ждать решения. Одобренные участники автоматически выйдут из команд и групп задач мероприятия.', confirmLabel: 'Вернуть', doneLabel: 'Возвращено' }) },
    { key: 'revoke-attendance', group: 'status', label: 'Отменить подтверждение присутствия', icon: 'fa-user-xmark', hidden: has('AttendanceConfirmed'), onRun: () => bulk.run({ action: 'revoke-attendance', title: 'Отменить подтверждение присутствия?', message: 'Отметка «присутствовал» будет снята.', confirmLabel: 'Отменить подтверждение', doneLabel: 'Отменено' }) },
  ];

  return (
      <div className="space-y-6">
        <PageHeader title="Заявки" description="Заявки волонтёров на участие. Ожидающие решения выделены цветом." />

        <div className="flex flex-wrap items-center gap-3">
          <Segmented label="Статус заявки" value={status} onChange={setStatus}
            options={[
              { value: '', label: 'Все' },
              { value: 'Pending', label: 'Ожидают' },
              { value: 'Approved', label: 'Одобрены' },
              { value: 'AttendanceConfirmed', label: 'Присутствовали' },
              { value: 'Rejected', label: 'Отклонены' },
              { value: 'Withdrawn', label: 'Отозваны' },
            ]} />
          <SearchInput label="Поиск по заявкам" placeholder="Волонтёр или мероприятие…" value={searchInput} onChange={setSearchInput} />
          <div className="ml-auto"><ColumnsToggle state={cols} /></div>
        </div>

        <Card className="overflow-clip">
          {!failed && (participations.length > 0 || selection.isSelectionMode) && <BulkBar selection={selection} pageIds={participations.filter(canSelect).map(p => p.id)} list={list} actions={bulkActions} busy={bulk.busy} />}
          {loading && participations.length === 0 ? (
            <ListSkeleton rows={8} />
          ) : failed ? (
            <ErrorState message="Не удалось загрузить заявки" onRetry={load} />
          ) : participations.length === 0 ? (
            <EmptyState icon="fa-clipboard-check"
              title={status === 'Pending' && !searchInput ? 'Нет заявок, ожидающих решения' : 'Заявки не найдены'}
              hint={status === 'Pending' && !searchInput ? 'Когда волонтёры подадут новые заявки, они появятся здесь.' : 'Измените поиск или выберите другой статус.'}
              action={(status || searchInput) ? <Button variant="secondary" size="sm" onClick={() => { setSearchInput(''); setStatus(''); }}>Показать все заявки</Button> : undefined} />
          ) : (
            <div className={`relative overflow-x-auto scroll-soft transition-opacity ${loading ? 'opacity-60' : ''}`}>
              <table className="rtable w-full text-sm">
                <thead>
                  <tr>
                    {selection.isSelectionMode && <th className="pl-4 pr-1 w-10 text-left"><span className="sr-only">Выбор</span></th>}
                    {shown('volunteer') && <th className="px-4 text-left">Волонтёр</th>}
                    {shown('event') && <th className="px-4 text-left">Мероприятие</th>}
                    {shown('createdAt') && <th className="px-4 text-left hidden md:table-cell">Подана</th>}
                    {shown('status') && <th className="px-4 text-left">Статус</th>}
                    <th className="px-4 text-right w-px whitespace-nowrap">Действия</th>
                  </tr>
                </thead>
                <tbody ref={windowRef} className="divide-y divide-line">
                  <Spacer as="tr" colSpan={colSpan} height={windowed.padTop} />
                  {participations.slice(windowed.start, windowed.end).map((p) => {
                    const actions = STATUS_ACTIONS[p.status] || [];
                    const isPending = p.status === 'Pending';
                    const selected = canSelect(p) && selection.isSelected(p.id);
                    return (
                      <tr key={p.id} className={selected ? selectedRowCls(true) : isPending ? 'bg-warning-50/40 shadow-[inset_3px_0_0_0_theme(colors.warning.600)]' : ''}>
                        {selection.isSelectionMode && (
                          <td className="pl-4 pr-1 py-3">
                            <RowSelect selection={selection} id={p.id} label={`заявка ${p.userName}`} disabled={!canSelect(p)} />
                          </td>
                        )}
                        {shown('volunteer') && <td className="px-4 py-3 rt-grow">
                          <div className="flex items-center gap-3 min-w-0">
                            <Avatar name={p.userName} thumb={p.userAvatarThumbnailUrl} />
                            <div className="min-w-0">
                              <Link to={`/users/${p.userId}`} target="_blank" rel="noopener noreferrer" title="Открыть профиль волонтёра" className="block font-medium text-ink-900 truncate max-w-[14rem] hover:underline no-underline">{p.userName}</Link>
                              <p className="meta truncate max-w-[14rem]">{p.userEmail}</p>
                            </div>
                          </div>
                        </td>}
                        {shown('event') && <td className="px-4 py-3 text-ink-700 rt-full">
                          <p className="line-clamp-2 max-w-[20rem]">{p.eventTitle}</p>
                          {p.adminComment && <p className="meta mt-0.5 line-clamp-1 max-w-[20rem]"><i className="far fa-comment mr-1" />{p.adminComment}</p>}
                          {p.withdrawalReason && <p className="meta mt-0.5 line-clamp-2 max-w-[20rem]" title={p.withdrawalReason}><i className="far fa-comment-dots mr-1" />Волонтёр: {p.withdrawalReason}</p>}
                        </td>}
                        {shown('createdAt') && <td className="px-4 py-3 hidden md:table-cell text-ink-500 whitespace-nowrap">{new Date(p.createdAt).toLocaleDateString('ru-RU')}</td>}
                        {shown('status') && <td className="px-4 py-3"><StatusBadge tone={STATUS_TONE[p.status] ?? 'neutral'}>{STATUS_LABEL[p.status] ?? p.status}</StatusBadge></td>}
                        <td className="px-4 py-3 rt-end">
                          <div className="flex items-center justify-end gap-1.5">
                            {isPending ? (
                              <>
                                <Button size="sm" variant="success" onClick={() => setActionModal({ participation: p, action: 'approve' })}><i className="fas fa-check" />Одобрить</Button>
                                <Button size="sm" variant="secondary" onClick={() => setActionModal({ participation: p, action: 'reject' })}>Отклонить</Button>
                              </>
                            ) : actions.map((action) => {
                              const config = ACTION_CONFIG[action];
                              const Icon = config.Icon;
                              return (
                                <button key={action} onClick={() => setActionModal({ participation: p, action })} title={config.label} aria-label={config.label} className={`p-1.5 rounded-lg transition ${config.iconColorClass}`}>
                                  <Icon className="w-4 h-4" />
                                </button>
                              );
                            })}
                            <Link to={`/users/${p.userId}`} target="_blank" rel="noopener noreferrer" title="Профиль волонтёра" aria-label={`Профиль: ${p.userName}`} className="icon-btn"><i className="far fa-user" /></Link>
                            <button onClick={() => setCommentModal(p)} title="Комментарий" aria-label="Комментарий" className="icon-btn"><CommentIcon className="w-4 h-4" /></button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  <Spacer as="tr" colSpan={colSpan} height={windowed.padBottom} />
                </tbody>
              </table>
            </div>
          )}
          <ListFooter list={list} />
        </Card>

        {/* Action Modal */}
        {actionModal && (
            <Modal
                title={ACTION_CONFIG[actionModal.action].modalTitle}
                isOpen={!!actionModal}
                onClose={cancelAction}
            >
              <ActionModal
                  participation={actionModal.participation}
                  action={actionModal.action}
                  onClose={() => setActionModal(null)}
                  onCancel={cancelAction}
                  dirtyRef={dialogDirty}
                  onSuccess={load}
              />
            </Modal>
        )}

        {/* Comment Modal */}
        {commentModal && (
            <Modal
                title="Комментарий администратора"
                isOpen={!!commentModal}
                onClose={cancelComment}
            >
              <CommentModal
                  participation={commentModal}
                  onClose={() => setCommentModal(null)}
                  onCancel={cancelComment}
                  dirtyRef={dialogDirty}
                  onSuccess={load}
              />
            </Modal>
        )}
      </div>
  );
}