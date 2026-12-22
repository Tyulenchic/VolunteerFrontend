import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { adminApi } from '../../api/admin';
import { useNotification } from '../../context/NotificationContext';
import { adminErrorMessage } from '../../utils/adminErrors';
import { useConfirm } from '../../components/ui/ConfirmDialog';
import { STATUS_TONE, StatusBadge } from '../../components/ui/StatusBadge';
import { AdminCover } from '../../components/admin/AdminCover';
import { ActionMenu, type MenuAction } from '../../components/ui/ActionMenu';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { PageHeader } from '../../components/ui/PageHeader';
import { SearchInput } from '../../components/ui/Input';
import { Pagination } from '../../components/ui/Pagination';
import { EmptyState, ErrorState } from '../../components/ui/PageStates';
import { useDebounced, useLatestRequest } from '../../hooks/useListHelpers';
import { Segmented } from '../../components/ui/Segmented';
import { CardGridSkeleton, ListSkeleton } from '../../components/ui/Skeleton';
import { NewsFormModal } from './NewsFormModal';
import type { AdminNewsListDto } from '../../types/admin';

type NewsStatus = 'Draft' | 'Published' | 'Archived';
type View = 'grid' | 'list';
const VIEW_KEY = 'admin.news.view';
// Выбранный вид запоминается в браузере, как у мероприятий; по умолчанию — привычный список.
const readView = (): View => { try { return localStorage.getItem(VIEW_KEY) === 'grid' ? 'grid' : 'list'; } catch { return 'list'; } };

export function AdminNewsPage() {
  const { notify } = useNotification();
  const confirm = useConfirm();
  const [searchParams, setSearchParams] = useSearchParams();
  const [news, setNews] = useState<AdminNewsListDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [total, setTotal] = useState(0);
  const beginRequest = useLatestRequest();

  // The URL is the single source of truth for status / search / page, so sidebar links, the dashboard
  // and the browser Back button all stay in sync with what is shown.
  const search = searchParams.get('search') ?? '';
  const rawStatus = searchParams.get('status');
  const statusFilter: NewsStatus | undefined =
      rawStatus === 'Draft' || rawStatus === 'Published' || rawStatus === 'Archived' ? rawStatus : undefined;
  const [searchInput, setSearchInput] = useState(search);
  const debouncedSearch = useDebounced(searchInput);
  const written = useRef(search);
  const [selectedNews, setSelectedNews] = useState<AdminNewsListDto | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [view, setView] = useState<View>(readView);
  const changeView = (v: View) => { setView(v); try { localStorage.setItem(VIEW_KEY, v); } catch { /* not remembered */ } };

  const skip = parseInt(searchParams.get('skip') || '0', 10);
  const take = 20;

  // Load news
  const load = useCallback(async () => {
    const isCurrent = beginRequest();
    try {
      setLoading(true);
      setFailed(false);
      const data = await adminApi.getNews(skip, take, search || undefined, statusFilter);
      if (!isCurrent()) return;
      setNews(data.Items || []);
      setTotal(data.Total || 0);
    } catch (e) {
      if (!isCurrent()) return;
      console.error(e);
      setNews([]);
      setTotal(0);
      setFailed(true);
    } finally {
      if (isCurrent()) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skip, search, statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  // Update URL params
  const updateParams = (newSearch?: string, newStatus?: NewsStatus) => {
    const params = new URLSearchParams();
    if (newSearch) params.set('search', newSearch);
    if (newStatus) params.set('status', newStatus);
    setSearchParams(params);
  };

  // Typing is debounced; the URL (and so the request) changes once per pause and the page resets to the first.
  useEffect(() => {
    if (debouncedSearch !== written.current) {
      written.current = debouncedSearch;
      updateParams(debouncedSearch || undefined, statusFilter);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedSearch]);

  // The URL changed from outside (sidebar link, Back): reflect it in the input.
  useEffect(() => {
    if (search !== written.current) {
      written.current = search;
      setSearchInput(search);
    }
  }, [search]);

  const handleStatusFilter = (status: NewsStatus | undefined) => {
    updateParams(search || undefined, status);
  };

  type StatusAction = 'publish' | 'unpublish' | 'archive' | 'restore';
  const STATUS_ACTIONS: Record<StatusAction, { run: (id: string) => Promise<unknown>; next: NewsStatus; done: string; failed: string; confirm?: { title: string; message: string; label: string } }> = {
    publish: { run: adminApi.publishNews, next: 'Published', done: 'Новость опубликована', failed: 'Не удалось опубликовать новость' },
    unpublish: {
      run: adminApi.unpublishNews, next: 'Draft', done: 'Новость снята с публикации', failed: 'Не удалось снять новость с публикации',
      confirm: { title: 'Снять с публикации?', message: 'Новость исчезнет с сайта и станет черновиком.', label: 'Снять' },
    },
    archive: {
      run: adminApi.archiveNews, next: 'Archived', done: 'Новость отправлена в архив', failed: 'Не удалось отправить новость в архив',
      confirm: { title: 'Отправить в архив?', message: 'Новость исчезнет с сайта. Её можно будет восстановить как черновик.', label: 'В архив' },
    },
    restore: { run: adminApi.restoreNews, next: 'Draft', done: 'Новость восстановлена как черновик', failed: 'Не удалось восстановить новость' },
  };

  // Одно действие за раз: повторное нажатие, пока запрос идёт, ничего не отправляет.
  const changeStatus = async (item: AdminNewsListDto, action: StatusAction) => {
    if (busyId) return;
    const a = STATUS_ACTIONS[action];
    if (a.confirm && !(await confirm({ title: a.confirm.title, message: `«${item.title}». ${a.confirm.message}`, confirmLabel: a.confirm.label }))) return;
    setBusyId(item.id);
    try {
      await a.run(item.id);
      setNews(list => list.map(n => (n.id === item.id ? { ...n, status: a.next } : n)));
      notify(a.done);
    } catch (e) {
      console.error(e);
      notify(adminErrorMessage(e, a.failed), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const STATUS_LABEL: Record<NewsStatus, string> = {
    Draft: 'Черновик',
    Published: 'Опубликована',
    Archived: 'В архиве',
  };

  const fmtDate = (s: string) => new Date(s).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });

  const setSkip = (n: number) => {
    const params = new URLSearchParams(searchParams);
    if (n > 0) params.set('skip', String(n)); else params.delete('skip');
    setSearchParams(params);
  };

  const remove = async (item: AdminNewsListDto) => {
    if (busyId) return;
    if (!(await confirm({ title: 'Удалить новость?', message: `«${item.title}» будет удалена без возможности восстановления.`, confirmLabel: 'Удалить' }))) return;
    setBusyId(item.id);
    try {
      await adminApi.deleteNews(item.id);
      notify('Новость удалена');
      if (news.length === 1 && skip > 0) setSkip(Math.max(0, skip - take)); else load();
    } catch (e) {
      console.error(e);
      notify(adminErrorMessage(e, 'Не удалось удалить новость'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const openEdit = (item: AdminNewsListDto) => { if (item.status !== 'Archived') { setSelectedNews(item); setIsFormOpen(true); } };
  const dateLine = (item: AdminNewsListDto) => (item.publishedAt ? `опубликована ${fmtDate(item.publishedAt)}` : `создана ${fmtDate(item.createdAt)}`);
  const scheduledLabel = (item: AdminNewsListDto): string | null =>
    item.status === 'Draft' && item.scheduledPublishAt
      ? `Опубликуется ${new Date(item.scheduledPublishAt).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`
      : null;
  const quickAction = (item: AdminNewsListDto) =>
    item.status === 'Draft' ? <Button size="sm" loading={busyId === item.id} onClick={() => changeStatus(item, 'publish')}><i className="fas fa-upload" />Опубликовать</Button> : null;

  const menuFor = (item: AdminNewsListDto): MenuAction[] => [
    { label: 'Редактировать', icon: 'fa-pen', onSelect: () => openEdit(item), hidden: item.status === 'Archived' },
    { label: 'Опубликовать', icon: 'fa-upload', onSelect: () => changeStatus(item, 'publish'), hidden: item.status !== 'Draft' },
    { label: 'Снять с публикации', icon: 'fa-eye-slash', onSelect: () => changeStatus(item, 'unpublish'), hidden: item.status !== 'Published' },
    { label: 'В архив', icon: 'fa-box-archive', onSelect: () => changeStatus(item, 'archive'), hidden: item.status !== 'Published' },
    { label: 'Восстановить', icon: 'fa-rotate-left', onSelect: () => changeStatus(item, 'restore'), hidden: item.status !== 'Archived' },
    { label: 'Удалить', icon: 'fa-trash', onSelect: () => remove(item), danger: true },
  ];

  const filtered = !!(searchInput || statusFilter);

  return (
    <div className="space-y-5">
      <PageHeader title="Новости" description="Публикации платформы: черновики, опубликованные и архив."
        actions={<Button onClick={() => { setSelectedNews(null); setIsFormOpen(true); }}><i className="fas fa-plus" />Создать новость</Button>} />

      <div className="flex flex-wrap items-center gap-3">
        <Segmented label="Статус новости" value={statusFilter ?? ''} onChange={v => handleStatusFilter((v as NewsStatus) || undefined)}
          options={[{ value: '', label: 'Все' }, { value: 'Draft', label: 'Черновики' }, { value: 'Published', label: 'Опубликованы' }, { value: 'Archived', label: 'Архив' }]} />
        <SearchInput label="Поиск по названию" placeholder="Поиск по названию…" value={searchInput} onChange={setSearchInput} />
        <div className="ml-auto">
          <Segmented<View> label="Вид" value={view} onChange={changeView}
            options={[{ value: 'grid', label: 'Сетка', icon: 'fa-table-cells-large' }, { value: 'list', label: 'Список', icon: 'fa-list' }]} />
        </div>
      </div>

      {view === 'grid' && !failed && news.length > 0 ? (
        <>
          <div className={`grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 transition-opacity ${loading ? 'opacity-60' : ''}`}>
            {news.map(item => (
              <NewsCard key={item.id} item={item} statusLabel={STATUS_LABEL[item.status]} dateLine={dateLine(item)} scheduled={scheduledLabel(item)}
                onOpen={() => openEdit(item)} quick={quickAction(item)} menu={menuFor(item)} />
            ))}
          </div>
          {total > take && <Card className="overflow-hidden"><Pagination skip={skip} take={take} total={total} onChange={setSkip} /></Card>}
        </>
      ) : view === 'grid' && loading && news.length === 0 ? (
        <CardGridSkeleton />
      ) : (
      <Card className="overflow-hidden">
        {loading && news.length === 0 ? (
          <ListSkeleton rows={6} />
        ) : failed ? (
          <ErrorState message="Не удалось загрузить новости" onRetry={load} />
        ) : news.length === 0 ? (
          <EmptyState icon="fa-newspaper"
            title={filtered ? 'Новости не найдены' : 'Новостей пока нет'}
            hint={filtered ? 'Измените поиск или статус.' : 'Создайте первую новость — она сохранится как черновик.'}
            action={filtered
              ? <Button variant="secondary" size="sm" onClick={() => { written.current = ''; setSearchInput(''); updateParams(); }}>Сбросить фильтры</Button>
              : <Button size="sm" onClick={() => { setSelectedNews(null); setIsFormOpen(true); }}><i className="fas fa-plus" />Создать новость</Button>} />
        ) : (
          <ul className={`divide-y divide-line transition-opacity ${loading ? 'opacity-60' : ''}`}>
            {news.map(item => (
              <li key={item.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3 hover:bg-surface-2 transition-colors">
                <button type="button" className="shrink-0 disabled:cursor-default" disabled={item.status === 'Archived'} onClick={() => openEdit(item)} aria-label={`Редактировать: ${item.title}`}>
                  <AdminCover src={item.coverImageUrl} icon="fa-newspaper" className="w-28 h-[72px] rounded-control" />
                </button>
                <div className="min-w-0 flex-1 basis-60">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm font-semibold text-ink-900 line-clamp-1">{item.title}</h3>
                    <StatusBadge tone={STATUS_TONE[item.status] ?? 'neutral'}>{STATUS_LABEL[item.status]}</StatusBadge>
                    {scheduledLabel(item) && <StatusBadge tone="pending"><i className="far fa-clock mr-1" />{scheduledLabel(item)}</StatusBadge>}
                  </div>
                  <p className="meta mt-1.5">
                    <i className="far fa-user mr-1.5" />{item.createdBy}
                    <span className="mx-2">·</span>
                    {dateLine(item)}
                  </p>
                </div>
                <div className="flex items-center gap-1 ml-auto">
                  {quickAction(item)}
                  <ActionMenu actions={menuFor(item)} label={`Действия: ${item.title}`} />
                </div>
              </li>
            ))}
          </ul>
        )}
        <Pagination skip={skip} take={take} total={total} onChange={setSkip} />
      </Card>
      )}

      <NewsFormModal
        isOpen={isFormOpen}
        onClose={() => { setIsFormOpen(false); setSelectedNews(null); }}
        onSuccess={() => { load(); setSelectedNews(null); }}
        news={selectedNews}
      />
    </div>
  );
}

/** Карточка новости в сетке: обложка со статусом поверх, заголовок, автор и дата, действия внизу. */
function NewsCard({ item, statusLabel, dateLine, scheduled, onOpen, quick, menu }: {
  item: AdminNewsListDto; statusLabel: string; dateLine: string; scheduled: string | null;
  onOpen: () => void; quick: React.ReactNode; menu: MenuAction[];
}) {
  const archived = item.status === 'Archived';
  return (
    <article className="flex flex-col overflow-hidden rounded-card border border-line bg-surface shadow-card hover:border-line-strong transition-colors">
      <button type="button" onClick={onOpen} disabled={archived} tabIndex={-1} aria-hidden className="block w-full disabled:cursor-default">
        <AdminCover src={item.coverImageUrl} icon="fa-newspaper" className="aspect-[16/9]">
          <span className="absolute inset-0 bg-gradient-to-b from-black/30 via-transparent to-transparent pointer-events-none" aria-hidden />
          <span className="absolute top-3 right-3 inline-flex rounded-full bg-surface/80 shadow-lg backdrop-blur-md">
            <StatusBadge tone={STATUS_TONE[item.status] ?? 'neutral'}>{statusLabel}</StatusBadge>
          </span>
        </AdminCover>
      </button>
      <div className="flex-1 px-4 pt-3.5 pb-4 space-y-2">
        <button type="button" onClick={onOpen} disabled={archived} className="text-left disabled:cursor-default" aria-label={archived ? undefined : `Редактировать: ${item.title}`}>
          <h3 className={`text-[15px] font-semibold text-ink-900 leading-snug line-clamp-2 ${archived ? '' : 'hover:text-brand-700'}`}>{item.title}</h3>
        </button>
        {scheduled && <div><StatusBadge tone="pending"><i className="far fa-clock mr-1" />{scheduled}</StatusBadge></div>}
        <p className="meta truncate"><i className="far fa-user mr-1.5" />{item.createdBy}</p>
        <p className="meta"><i className="far fa-calendar mr-1.5" />{dateLine}</p>
      </div>
      <div className="flex items-center justify-end gap-1 px-4 py-2.5 border-t border-line min-h-[3.25rem]">
        {quick}<ActionMenu actions={menu} label={`Действия: ${item.title}`} />
      </div>
    </article>
  );
}
