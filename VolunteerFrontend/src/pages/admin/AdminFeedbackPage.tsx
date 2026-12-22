import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { feedbackApi, type FeedbackItem, type FeedbackReply } from '../../api/feedback';
import { FeedbackReplyForm } from '../../components/admin/FeedbackReplyForm';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { useConfirm } from '../../components/ui/ConfirmDialog';
import { PageHeader } from '../../components/ui/PageHeader';
import { BulkBar, ListFooter, RowSelect, Spacer, allows, selectedOf, selectedRowCls, type BulkAction } from '../../components/ui/BulkSelect';
import { EmptyState, ErrorState } from '../../components/ui/PageStates';
import { Segmented } from '../../components/ui/Segmented';
import { ListSkeleton } from '../../components/ui/Skeleton';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { useNotification } from '../../context/NotificationContext';
import { useAdminList } from '../../hooks/useAdminList';
import { useSelection } from '../../hooks/useSelection';
import { useBulkAction } from '../../hooks/useBulkAction';
import { useWindowedRows } from '../../hooks/useWindowedRows';
import { adminErrorMessage } from '../../utils/adminErrors';
import { announceFeedbackRead, useAdminCounters } from '../../utils/adminCounters';

type Filter = 'unread' | 'all';

const fmt = (iso: string) => new Date(iso).toLocaleString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/**
 * Обращения с формы «Написать нам». Новое обращение приходит в колокольчик и (если задан App:AdminEmail) на почту;
 * здесь их читают, отвечают (письмо уходит с почтового ящика сайта, ответ сохраняется), отмечают прочитанными и удаляют.
 * Ссылка из письма открывает страницу с нужным обращением (?open=…).
 */
export function AdminFeedbackPage() {
  const { notify } = useNotification();
  const confirm = useConfirm();
  const [params, setParams] = useSearchParams();
  const openId = params.get('open');

  const [filter, setFilter] = useState<Filter>(openId ? 'all' : 'unread');
  const unreadCount = useAdminCounters().feedback?.unread ?? 0;
  const filterKey = `${filter}|${openId ?? ''}`;
  const list = useAdminList<FeedbackItem>({
    listKey: 'feedback', filterKey, getId: f => f.id,
    fetchPage: async (skip, take) => {
      const page = await feedbackApi.list(skip, take, filter === 'unread' ? false : undefined);
      let rows = page.items;
      // Обращение из письма может оказаться не на этой странице списка — подгружаем его отдельно и показываем первым.
      if (openId && skip === 0 && !rows.some(r => r.id === openId)) {
        try { rows = [await feedbackApi.get(openId), ...rows]; } catch { /* удалено — просто нет в списке */ }
      }
      return { items: rows, total: page.totalCount };
    },
  });
  const { items, loading, failed, reload } = list;
  const load = async () => reload();
  const selection = useSelection(filterKey, list.total);
  const bulk = useBulkAction('feedback', selection, list);
  const [windowRef, windowed] = useWindowedRows<HTMLUListElement>(items.length, { enabled: list.all, estimate: 96 });
  const [expanded, setExpanded] = useState<string | null>(openId);
  const [busy, setBusy] = useState<string | null>(null);
  const [replying, setReplying] = useState<string | null>(null);

  // Отметка «заходил в раздел» для сервера. Цифра у «Обращений» в меню и на вкладке — сколько писем ещё не прочитано,
  // она уменьшается, когда письмо открыли или отметили прочитанным.
  useEffect(() => {
    feedbackApi.markSeen().then(announceFeedbackRead).catch(() => { /* цифра обнулится при следующем заходе */ });
  }, []);

  const copyEmail = async (email: string) => {
    try { await navigator.clipboard.writeText(email); notify(`Адрес ${email} скопирован`); }
    catch { notify(`Не удалось скопировать. Адрес: ${email}`, 'error'); }
  };
  const patch = (id: string, change: Partial<FeedbackItem>) => list.setItems(rows => rows.map(i => (i.id === id ? { ...i, ...change } : i)));

  const onReplySent = (item: FeedbackItem, reply: FeedbackReply) => {
    patch(item.id, { replies: [...item.replies, reply], isRead: true });
    setReplying(null);
    announceFeedbackRead();
  };

  const markRead = async (item: FeedbackItem) => {
    if (item.isRead) return;
    setBusy(item.id);
    try { await feedbackApi.markRead(item.id); patch(item.id, { isRead: true }); announceFeedbackRead(); }
    catch (e) { notify(adminErrorMessage(e, 'Не удалось отметить обращение.'), 'error'); }
    finally { setBusy(null); }
  };

  const toggle = (item: FeedbackItem) => {
    const next = expanded === item.id ? null : item.id;
    setExpanded(next);
    setReplying(null);
    if (next) void markRead(item);   // открыли — значит прочитали
    if (openId) setParams({}, { replace: true });
  };

  const [readingAll, setReadingAll] = useState(false);
  const readAll = async () => {
    if (readingAll) return;
    setReadingAll(true);
    try { await feedbackApi.markAllRead(); notify('Все обращения отмечены прочитанными'); announceFeedbackRead(); await load(); }
    catch (e) { notify(adminErrorMessage(e, 'Не удалось отметить обращения.'), 'error'); }
    finally { setReadingAll(false); }
  };

  const remove = async (item: FeedbackItem) => {
    if (!(await confirm({ title: 'Удалить обращение?', message: `Обращение от ${item.name} будет удалено без возможности восстановления.`, confirmLabel: 'Удалить' }))) return;
    setBusy(item.id);
    try {
      await feedbackApi.remove(item.id);
      notify('Обращение удалено');
      await load();
    } catch (e) { notify(adminErrorMessage(e, 'Не удалось удалить обращение.'), 'error'); }
    finally { setBusy(null); }
  };

  const sel = selectedOf(selection, list, f => f.id);
  const bulkActions: BulkAction[] = [
    { key: 'read', label: 'Прочитано', icon: 'fa-check-double', hidden: !allows(sel, f => !f.isRead), onRun: () => void bulk.run({ action: 'read', title: 'Отметить прочитанными?', message: 'Выбранные обращения будут отмечены прочитанными.', confirmLabel: 'Отметить', doneLabel: 'Отмечено прочитанными' }).then(announceFeedbackRead) },
    { key: 'delete', label: 'Удалить', icon: 'fa-trash', danger: true, onRun: () => void bulk.run({ action: 'delete', title: 'Удалить обращения?', message: 'Обращения будут удалены без возможности восстановления.', confirmLabel: 'Удалить', danger: true, doneLabel: 'Удалено' }).then(announceFeedbackRead) },
  ];

  return (
    <div className="space-y-5">
      <PageHeader title="Обращения" description="Сообщения, отправленные посетителями через форму «Написать нам»."
        actions={<Button variant="secondary" loading={readingAll} onClick={readAll}><i className="fas fa-check-double" aria-hidden /> Прочитать все</Button>} />

      <Segmented<Filter> label="Показывать" value={filter} onChange={setFilter}
        options={[{ value: 'unread', label: 'Непрочитанные', count: unreadCount, countTone: 'action', countLabel: `Непрочитанных обращений: ${unreadCount}` }, { value: 'all', label: 'Все' }]} />

      {failed ? <Card><ErrorState message="Не удалось загрузить обращения." onRetry={load} /></Card>
        : loading && items.length === 0 ? <Card><ListSkeleton /></Card>
        : items.length === 0 ? <Card><EmptyState icon="fa-envelope-open" title={filter === 'unread' ? 'Непрочитанных обращений нет' : 'Обращений пока нет'} hint="Новые сообщения появятся здесь и в уведомлениях." /></Card>
        : (
          <Card className={`overflow-clip transition-opacity ${loading ? 'opacity-60' : ''}`}>
            <BulkBar selection={selection} pageIds={items.map(i => i.id)} list={list} actions={bulkActions} busy={bulk.busy} />
            <ul ref={windowRef} className="divide-y divide-line">
              <Spacer height={windowed.padTop} />
              {items.slice(windowed.start, windowed.end).map(item => {
                const open = expanded === item.id;
                const selected = selection.isSelected(item.id);
                return (
                  <li key={item.id} id={`feedback-${item.id}`} className={`flex items-start gap-3 px-5 py-4 ${open ? 'bg-surface-3/40' : ''} ${selectedRowCls(selected)}`}>
                    <RowSelect selection={selection} id={item.id} label={`обращение ${item.name}`} className="mt-1.5" />
                    <div className="min-w-0 flex-1">
                    <button type="button" onClick={() => toggle(item)} className="w-full text-left flex items-start gap-3" aria-expanded={open}>
                      <span className={`mt-1.5 w-2.5 h-2.5 rounded-full shrink-0 ${item.isRead ? 'bg-transparent' : 'bg-[#3B82F6] shadow-[0_0_0_3px_rgba(59,130,246,.25)]'}`} aria-hidden />
                      {!item.isRead && <span className="sr-only">Не прочитано.</span>}
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className={`text-ink-900 ${item.isRead ? 'font-medium' : 'font-semibold'}`}>{item.name}</span>
                          <span className="meta">{item.email}</span>
                          {!item.isRead && <StatusBadge tone="brand">Новое</StatusBadge>}
                        </span>
                        <span className={`block text-sm text-ink-500 mt-0.5 ${open ? 'whitespace-pre-line' : 'truncate'}`}>{item.message}</span>
                        <span className="block meta mt-1">{fmt(item.createdAt)}</span>
                      </span>
                      <i className={`fas fa-chevron-down text-xs text-ink-400 mt-2 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
                    </button>
                    {open && item.replies.length > 0 && (
                      <ul className="mt-3 ml-5 space-y-2" aria-label="Отправленные ответы">
                        {item.replies.map(reply => (
                          <li key={reply.id} className="rounded-xl border border-line bg-surface-2 px-4 py-3">
                            <p className="meta">Ответ отправлен {fmt(reply.createdAt)}{reply.adminName ? ` · ${reply.adminName}` : ''}</p>
                            <p className="text-sm text-ink-700 whitespace-pre-line mt-1">{reply.message}</p>
                          </li>
                        ))}
                      </ul>
                    )}
                    {open && replying === item.id && (
                      <FeedbackReplyForm feedbackId={item.id} email={item.email} onSent={reply => onReplySent(item, reply)} onCancel={() => setReplying(null)} />
                    )}
                    {open && (
                      <div className="flex flex-wrap gap-2 mt-3 pl-5">
                        {replying !== item.id && (
                          <Button size="sm" onClick={() => setReplying(item.id)}>
                            <i className="fas fa-reply" aria-hidden /> Ответить
                          </Button>
                        )}
                        <Button size="sm" variant="secondary" onClick={() => copyEmail(item.email)}>
                          <i className="fas fa-copy" aria-hidden /> Скопировать адрес
                        </Button>
                        {!item.isRead && <Button size="sm" variant="secondary" loading={busy === item.id} onClick={() => markRead(item)}>Отметить прочитанным</Button>}
                        <Button size="sm" variant="ghost" loading={busy === item.id} onClick={() => remove(item)}><i className="fas fa-trash" aria-hidden /> Удалить</Button>
                      </div>
                    )}
                    </div>
                  </li>
                );
              })}
              <Spacer height={windowed.padBottom} />
            </ul>
            <ListFooter list={list} />
          </Card>
        )}
    </div>
  );
}
