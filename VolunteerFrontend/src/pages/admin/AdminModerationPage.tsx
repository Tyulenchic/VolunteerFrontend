import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { moderationApi, type PendingAvatar, type PendingAvatarPage } from '../../api/moderation';
import { BlockedTermsPanel } from '../../components/admin/BlockedTermsPanel';
import { ReportsQueue } from '../../components/admin/ReportsQueue';
import { useCloseGuard } from '../../hooks/useCloseGuard';
import { Modal } from '../../components/Modal';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { PageHeader } from '../../components/ui/PageHeader';
import { Pagination } from '../../components/ui/Pagination';
import { Segmented } from '../../components/ui/Segmented';
import { EmptyState, ErrorState } from '../../components/ui/PageStates';
import { ListSkeleton } from '../../components/ui/Skeleton';
import { useNotification } from '../../context/NotificationContext';
import { useAuthBlobUrl } from '../../components/SecureImage';
import { adminErrorMessage } from '../../utils/adminErrors';
import { useAdminCounters } from '../../utils/adminCounters';
import { announceAdminCountersChanged } from '../../utils/adminCountersEvent';

const TAKE = 12;
const MAX_REASON = 500;

type Kind = 'avatars' | 'covers';

/** Чем очередь аватаров отличается от очереди обложек: запросы, подписи и пропорции превью. */
const QUEUE: Record<Kind, {
  load: (skip: number, take: number) => Promise<PendingAvatarPage>;
  approve: (userId: string) => Promise<void>;
  reject: (userId: string, reason: string) => Promise<void>;
  /** «аватар» / «обложку» — для подписей и сообщений. */
  noun: string;
  approved: string;
  rejected: string;
  empty: string;
  aspect: string;
}> = {
  avatars: {
    load: moderationApi.pendingAvatars, approve: moderationApi.approveAvatar, reject: moderationApi.rejectAvatar,
    noun: 'аватар', approved: 'Аватар одобрен', rejected: 'Аватар отклонён',
    empty: 'Новые аватары появятся здесь и в уведомлениях.', aspect: 'aspect-square',
  },
  covers: {
    load: moderationApi.pendingCovers, approve: moderationApi.approveCover, reject: moderationApi.rejectCover,
    noun: 'обложку', approved: 'Обложка одобрена', rejected: 'Обложка отклонена',
    empty: 'Новые обложки профилей появятся здесь и в уведомлениях.', aspect: 'aspect-[3/1]',
  },
};

/** Картинка на проверке: непубличная, поэтому загружается запросом с токеном. */
function PendingPhoto({ url, name, aspect }: { url: string; name: string; aspect: string }) {
  const src = useAuthBlobUrl(url);
  return (
    <div className={`${aspect} w-full bg-surface-3 flex items-center justify-center overflow-hidden`}>
      {src ? <img src={src} alt={`На проверке: ${name}`} className="w-full h-full object-cover" />
        : <span className="spinner text-brand-500" aria-label="Загрузка изображения" />}
    </div>
  );
}

type Tab = Kind | 'reports' | 'terms';
const TABS: Tab[] = ['avatars', 'covers', 'reports', 'terms'];

const DESCRIPTIONS: Record<Tab, string> = {
  avatars: 'Новые фото профиля сначала видит только их владелец. Одобрите фото, чтобы его увидели остальные, или отклоните с причиной — пользователь получит письмо.',
  covers: 'Обложки профилей (широкая картинка над фото) проверяются так же, как аватары: пока обложка не одобрена, остальные видят стандартную обложку сайта.',
  reports: 'Жалобы пользователей на чужие профили. Выберите меру — пользователь получит письмо, решение попадёт в журнал действий.',
  terms: 'Выражения, которые нельзя использовать в имени, «О себе» и других текстах профиля. Проверка учитывает регистр, похожие буквы и повторы.',
};

/** Модерация: очереди аватаров и обложек, жалобы на профили и словарь запрещённых выражений. Вкладка хранится в адресе (?tab=). */
export function AdminModerationPage() {
  const [params, setParams] = useSearchParams();
  const requested = params.get('tab') as Tab | null;
  const tab: Tab = requested && TABS.includes(requested) ? requested : 'avatars';
  // Те же числа, что у «Модерации» в меню: по вкладкам они в сумме дают число в меню и обновляются после каждого решения.
  const { moderation } = useAdminCounters();
  // Число открытых жалоб из самого списка свежее числа меню (оно обновляется раз в минуту): пока вкладка «Жалобы»
  // открыта, кружок показывает то, что видно в списке, а меню просим перечитать числа, если они разошлись.
  const [openReports, setOpenReports] = useState<number | null>(null);
  const reportsInMenu = moderation?.reports ?? 0;
  const onOpenReports = useCallback((count: number) => {
    setOpenReports(count);
    announceAdminCountersChanged();
  }, []);
  const reportsCount = tab === 'reports' && openReports !== null ? openReports : reportsInMenu;
  const select = (t: Tab) => setParams(t === 'avatars' ? {} : { tab: t }, { replace: true });

  return (
    <div className="space-y-5">
      <PageHeader title="Модерация" description={DESCRIPTIONS[tab]} />
      <Segmented label="Раздел модерации" value={tab} onChange={select} options={[
        { value: 'avatars', label: 'Аватары', icon: 'fa-image', count: moderation?.avatars, countTone: 'action', countLabel: `Аватаров на проверке: ${moderation?.avatars ?? 0}` },
        { value: 'covers', label: 'Обложки', icon: 'fa-panorama', count: moderation?.covers, countTone: 'action', countLabel: `Обложек на проверке: ${moderation?.covers ?? 0}` },
        { value: 'reports', label: 'Жалобы', icon: 'fa-flag', count: reportsCount, countTone: 'action', countLabel: `Открытых жалоб: ${reportsCount}` },
        { value: 'terms', label: 'Запрещённые выражения', icon: 'fa-ban' },
      ]} />
      {(tab === 'avatars' || tab === 'covers') && <PictureQueue key={tab} kind={tab} />}
      {tab === 'reports' && <ReportsQueue onOpenCountChange={onOpenReports} />}
      {tab === 'terms' && <BlockedTermsPanel />}
    </div>
  );
}

/** Очередь новых аватаров или обложек. До одобрения картинка видна только своему владельцу. */
function PictureQueue({ kind }: { kind: Kind }) {
  const q = QUEUE[kind];
  const { notify } = useNotification();
  const [skip, setSkip] = useState(0);
  const [items, setItems] = useState<PendingAvatar[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<PendingAvatar | null>(null);
  const [reason, setReason] = useState('');
  const closeReject = useCloseGuard(() => reason.trim() !== '', () => setRejecting(null), !!busy);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const page = await q.load(skip, TAKE);
      // после решения последняя страница могла опустеть — возвращаемся назад
      if (page.items.length === 0 && skip > 0) { setSkip(Math.max(0, skip - TAKE)); return; }
      setItems(page.items); setTotal(page.totalCount);
    } catch (err) { setError(adminErrorMessage(err, 'Не удалось загрузить очередь на проверку.')); }
    finally { setLoading(false); }
  }, [skip, q]);
  useEffect(() => { void load(); }, [load]);

  const approve = async (a: PendingAvatar) => {
    setBusy(a.userId);
    try { await q.approve(a.userId); notify(q.approved); await load(); }
    catch (err) { notify(adminErrorMessage(err, `Не удалось одобрить ${q.noun}.`), 'error'); }
    finally { setBusy(null); }
  };

  const reject = async () => {
    if (!rejecting || !reason.trim()) return;
    setBusy(rejecting.userId);
    try {
      await q.reject(rejecting.userId, reason.trim());
      notify(`${q.rejected}, пользователь получит письмо с причиной`, 'info');
      setRejecting(null); setReason(''); await load();
    } catch (err) { notify(adminErrorMessage(err, `Не удалось отклонить ${q.noun}.`), 'error'); }
    finally { setBusy(null); }
  };

  return (
    <div className="space-y-5">
      {error ? <ErrorState message={error} onRetry={load} />
        : loading && items.length === 0 ? <ListSkeleton />
        : items.length === 0 ? <EmptyState icon="fa-circle-check" title="Очередь пуста" hint={q.empty} />
        : (
          <ul className={`grid gap-4 sm:grid-cols-2 ${kind === 'covers' ? 'xl:grid-cols-3' : 'lg:grid-cols-3 xl:grid-cols-4'}`}>
            {items.map(a => (
              <li key={a.userId}>
                <Card className="overflow-hidden">
                  <PendingPhoto url={a.previewUrl} name={a.displayName} aspect={q.aspect} />
                  <div className="p-4 space-y-3">
                    <div>
                      <p className="font-semibold text-ink-900 truncate">{a.displayName}</p>
                      <p className="meta">Загружено {new Date(a.uploadedAt).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</p>
                    </div>
                    <div className="flex gap-2">
                      <Button size="sm" variant="success" loading={busy === a.userId} onClick={() => approve(a)}><i className="fas fa-check" aria-hidden /> Одобрить</Button>
                      <Button size="sm" variant="danger" disabled={busy === a.userId} onClick={() => { setRejecting(a); setReason(''); }}><i className="fas fa-xmark" aria-hidden /> Отклонить</Button>
                    </div>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        )}

      {total > TAKE && <Pagination skip={skip} take={TAKE} total={total} onChange={setSkip} />}

      {rejecting && (
        <Modal isOpen onClose={closeReject} title={`Отклонить ${q.noun}: ${rejecting.displayName}`}>
          <div className="space-y-4">
            <label className="block text-sm text-ink-700">
              Причина (её увидит пользователь)
              <textarea value={reason} onChange={e => setReason(e.target.value.slice(0, MAX_REASON))} rows={4} autoFocus
                className="mt-1.5 w-full rounded-control border border-line-strong bg-surface-3 p-3 text-ink-900" />
            </label>
            <p className="meta text-right">{reason.length}/{MAX_REASON}</p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={closeReject} disabled={!!busy}>Отмена</Button>
              <Button variant="danger" loading={!!busy} disabled={!reason.trim()} onClick={reject}>Отклонить и удалить</Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
