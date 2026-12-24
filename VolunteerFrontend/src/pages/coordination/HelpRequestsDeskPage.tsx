import { useCallback, useEffect, useRef, useState } from 'react';
import { coordinationApi } from '../../api/coordination';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { useConfirm } from '../../components/ui/ConfirmDialog';
import { Field, SearchInput } from '../../components/ui/Input';
import { PageHeader } from '../../components/ui/PageHeader';
import { EmptyState, ErrorState } from '../../components/ui/PageStates';
import { Pagination } from '../../components/ui/Pagination';
import { Segmented } from '../../components/ui/Segmented';
import { ListSkeleton } from '../../components/ui/Skeleton';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { useAuth } from '../../context/AuthContext';
import { useNotification } from '../../context/NotificationContext';
import { useDebounced, useLatestRequest, usePaging } from '../../hooks/useListHelpers';
import type { HelpRequest, HelpRequestStatus, HelpRequestStatusCounts } from '../../types/coordination';
import { adminErrorMessage } from '../../utils/adminErrors';
import { HELP_CATEGORIES, HELP_LOOK, formatDate } from '../../utils/coordination';
import { FormModal } from './forms';
import { useCoordinatorOrganizationsState, type OrganizationOption } from './useCoordinatorOrganizations';

const TAKE = 20;
type Filter = HelpRequestStatus | 'All';
const STATUSES: HelpRequestStatus[] = ['New', 'Accepted', 'InProgress', 'Completed', 'Rejected', 'Cancelled', 'Ignored'];
type Dialog = { request: HelpRequest; kind: 'accept' | 'Completed' | 'Rejected' };

/** Заявки на помощь: новые можно взять от имени организации, принятые — довести до конца. */
/** Контакты одной строкой без пустых частей: «Иван, +373…, ivan@…, адрес». */
const contactLine = (r: HelpRequest): string =>
  [[r.contactName, r.contactPhone].filter(Boolean).join(', '), r.contactEmail, r.address].filter(Boolean).join(' · ');

export function HelpRequestsDeskPage() {
  const { notify } = useNotification();
  const { isAdmin } = useAuth();
  const begin = useLatestRequest();
  const [status, setStatus] = useState<Filter>('All');
  const [search, setSearch] = useState('');
  const query = useDebounced(search);
  const [skip, setSkip] = usePaging(`${status}|${query}`);
  const [items, setItems] = useState<HelpRequest[] | null>(null);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<HelpRequestStatusCounts | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const orgsState = useCoordinatorOrganizationsState();
  const confirm = useConfirm();

  const load = useCallback(async () => {
    const isCurrent = begin();
    setError(null);
    try {
      const page = await coordinationApi.helpRequests({ status: status === 'All' ? undefined : status, search: query, skip, take: TAKE });
      if (!isCurrent()) return;
      setItems(page.items); setTotal(page.totalCount); setCounts(page.statusCounts ?? null);
    } catch (err) {
      if (isCurrent()) setError(adminErrorMessage(err, 'Не удалось загрузить заявки.'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, query, skip]);
  useEffect(() => { void load(); }, [load]);

  // Одно действие за раз: пока запрос идёт, кнопки заявок заблокированы (защита от двойного клика).
  // pendingId — заявка, по которой идёт действие (на её кнопке крутится индикатор).
  const [pendingId, setPendingId] = useState<string | null>(null);
  const pendingRef = useRef(false);
  const run = async (action: () => Promise<unknown>, done: string, requestId = '') => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPendingId(requestId);
    try {
      try {
        await action();
        notify(done);
        setDialog(null);
      } catch (err) {
        notify(adminErrorMessage(err, 'Не удалось выполнить действие.'), 'error');
      }
      await load();
    } finally {
      pendingRef.current = false;
      setPendingId(null);
    }
  };
  const pending = pendingId !== null;

  const ignore = async (r: HelpRequest) => {
    if (await confirm({ title: 'Игнорировать заявку', message: `«${r.title}» будет закрыта без ответа: автору ничего не отправится. Заявка останется в списке «Закрыта без ответа», администратор может её вернуть.`, confirmLabel: 'Игнорировать' })) {
      await run(() => coordinationApi.helpRequestStatus(r.id, 'Ignored', ''), 'Заявка закрыта без ответа', r.id);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Заявки на помощь" description="Контакты и адрес новой заявки открываются организации после того, как она берёт заявку." />
      <div className="flex flex-wrap items-center gap-3">
        <Segmented<Filter> label="Статус заявки" value={status} onChange={setStatus} options={[
          { value: 'All', label: 'Все', count: counts?.All, countTone: 'muted', countLabel: `Всего заявок: ${counts?.All ?? 0}` },
          ...STATUSES.map(v => ({
            value: v as Filter, label: HELP_LOOK[v].label, count: counts?.[v],
            // Новые ждут, пока их кто-нибудь возьмёт, поэтому их число выделено, как в меню админки.
            countTone: v === 'New' ? 'action' as const : 'muted' as const,
            countLabel: `Заявок «${HELP_LOOK[v].label}»: ${counts?.[v] ?? 0}`,
          })),
        ]} />
        <SearchInput label="Поиск по теме и городу" placeholder="Тема или город" value={search} onChange={setSearch} />
      </div>

      {error ? <ErrorState message={error} onRetry={load} />
        : !items ? <ListSkeleton />
        : items.length === 0 ? <EmptyState icon="fa-hand-holding-heart" title="Заявок нет" />
        : (
          <Card>
            <ul className="divide-y divide-line">
              {items.map(r => (
                <li key={r.id} className="flex flex-wrap items-start gap-4 px-5 py-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="min-w-0 break-words font-semibold text-ink-900">{r.title}</span>
                      <StatusBadge tone={HELP_LOOK[r.status].tone}>{HELP_LOOK[r.status].label}</StatusBadge>
                      {r.fromGuest && <StatusBadge tone="completed">Без регистрации</StatusBadge>}
                    </div>
                    <p className="meta">{HELP_CATEGORIES[r.category]} · {r.city} · подана {formatDate(r.createdAt)}{r.neededBy && <> · нужно к {formatDate(r.neededBy)}</>}</p>
                    <p className="text-sm text-ink-500 mt-1 whitespace-pre-line break-words">{r.description}</p>
                    {r.contactsHidden
                      ? <p className="meta mt-1"><i className="fas fa-lock" aria-hidden /> Контакты скрыты до принятия заявки</p>
                      : <p className="text-sm text-ink-700 mt-1 break-words">{contactLine(r) || 'Контакты не указаны'}</p>}
                    {!r.canEmail && <p className="meta mt-1"><i className="fas fa-phone" aria-hidden /> E-mail не указан: об ответе сообщите по телефону</p>}
                    {r.organizationName && <p className="meta mt-1">Взяла: {r.organizationName}{r.responsibleName && <> · ответственный: {r.responsibleName}</>}{r.eventTitle && <> · мероприятие «{r.eventTitle}»</>}</p>}
                    {r.resolutionComment && <p className="meta mt-1">Итог: {r.resolutionComment}</p>}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {r.status === 'New' && <Button size="sm" disabled={pending} onClick={() => setDialog({ request: r, kind: 'accept' })}>Взять заявку</Button>}
                    {r.status === 'Accepted' && <Button size="sm" variant="info" loading={pendingId === r.id} disabled={pending} onClick={() => run(() => coordinationApi.helpRequestStatus(r.id, 'InProgress', ''), 'Заявка в работе', r.id)}>Начать выполнение</Button>}
                    {(r.status === 'Accepted' || r.status === 'InProgress') && <Button size="sm" variant="success" disabled={pending} onClick={() => setDialog({ request: r, kind: 'Completed' })}>Выполнена</Button>}
                    {(r.status === 'Accepted' || r.status === 'InProgress' || (r.status === 'New' && isAdmin)) && <Button size="sm" variant="danger" disabled={pending} onClick={() => setDialog({ request: r, kind: 'Rejected' })}>Отклонить</Button>}
                    {(r.status === 'Accepted' || r.status === 'InProgress' || (r.status === 'New' && isAdmin)) && <Button size="sm" variant="ghost" loading={pendingId === r.id} disabled={pending} onClick={() => ignore(r)}>Игнорировать</Button>}
                    {r.status === 'Ignored' && isAdmin && <Button size="sm" variant="secondary" loading={pendingId === r.id} disabled={pending} onClick={() => run(() => coordinationApi.helpRequestStatus(r.id, 'New', ''), 'Заявка возвращена в новые', r.id)}>Вернуть</Button>}
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        )}
      {total > TAKE && <Pagination skip={skip} take={TAKE} total={total} onChange={setSkip} />}

      {dialog?.kind === 'accept' && <AcceptRequest title={dialog.request.title} orgs={orgsState.orgs} orgsStatus={orgsState.status} onRetryOrgs={orgsState.retry} onClose={() => setDialog(null)}
        onSave={organizationId => run(() => coordinationApi.acceptHelpRequest(dialog.request.id, organizationId), 'Заявка принята')} />}
      {dialog && dialog.kind !== 'accept' && <CloseRequest request={dialog.request} status={dialog.kind} onClose={() => setDialog(null)}
        onSave={comment => run(() => coordinationApi.helpRequestStatus(dialog.request.id, dialog.kind as HelpRequestStatus, comment), dialog.kind === 'Completed' ? 'Заявка выполнена' : 'Заявка отклонена')} />}
    </div>
  );
}

function AcceptRequest({ title, orgs, orgsStatus, onRetryOrgs, onClose, onSave }: { title: string; orgs: OrganizationOption[]; orgsStatus: 'loading' | 'ready' | 'failed'; onRetryOrgs: () => void; onClose: () => void; onSave: (organizationId: string) => Promise<void> }) {
  const [chosen, setChosen] = useState('');
  const organizationId = chosen || orgs[0]?.id || '';
  return (
    <FormModal title="Взять заявку" submitLabel="Взять" onClose={onClose} disabled={!organizationId} onSubmit={() => onSave(organizationId)}>
      <p className="text-sm text-ink-500">«{title}»</p>
      {orgsStatus === 'loading' ? <p className="meta">Загрузка организаций...</p>
        : orgsStatus === 'failed' ? (
          <p className="text-sm text-danger-700">Не удалось загрузить организации. <button type="button" className="underline" onClick={onRetryOrgs}>Повторить</button></p>
        ) : orgs.length === 0 ? <p className="meta">Нет организации, от имени которой можно взять заявку.</p> : (
        <Field label="От имени организации">
          <select className="w-full px-3 py-2 text-sm" value={organizationId} onChange={e => setChosen(e.target.value)}>
            {orgs.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </Field>
      )}
    </FormModal>
  );
}

/** Закрытие заявки. При отказе показывается письмо, которое получит автор, а без e-mail — текст, чтобы прочитать по телефону. */
function CloseRequest({ request, status, onClose, onSave }: { request: HelpRequest; status: 'Completed' | 'Rejected'; onClose: () => void; onSave: (comment: string) => Promise<void> }) {
  const [comment, setComment] = useState('');
  const rejected = status === 'Rejected';
  const about = request.fromGuest ? `ваша заявка на помощь от ${formatDate(request.createdAt)}` : `ваша заявка «${request.title}»`;
  return (
    <FormModal title={rejected ? 'Отклонить заявку' : 'Заявка выполнена'} submitLabel={rejected ? 'Отклонить' : 'Отметить выполненной'}
      onClose={onClose} disabled={rejected && !comment.trim()} values={comment} onSubmit={() => onSave(comment)}>
      <p className="text-sm text-ink-500">«{request.title}»</p>
      <Field label={rejected ? 'Причина отказа' : 'Что сделано (необязательно)'} hint="Это увидит автор заявки.">
        <textarea className="w-full px-3 py-2 text-sm" rows={3} maxLength={1000} value={comment} onChange={e => setComment(e.target.value)} />
      </Field>
      {rejected && (
        <section aria-label="Ответ автору" className="rounded-lg border border-line p-3 text-sm text-ink-700 space-y-1.5">
          <p className="font-medium text-ink-900">
            {request.canEmail ? 'Автору уйдёт письмо:' : 'Письмо отправить некуда. Позвоните и прочитайте:'}
          </p>
          <p>Здравствуйте! К сожалению, мы не сможем помочь: {about} отклонена.</p>
          <p>Причина: {comment.trim() || '…'}</p>
          {!request.canEmail && request.contactPhone && <p className="meta">Телефон: {request.contactPhone}</p>}
        </section>
      )}
    </FormModal>
  );
}
