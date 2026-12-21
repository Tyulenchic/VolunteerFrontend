import { useCallback, useEffect, useRef, useState } from 'react';
import { bookletApi } from '../../api/booklet';
import type { BookletScan } from '../../types/booklet';
import { useNotification } from '../../context/NotificationContext';
import { mapApiError } from '../../utils/apiError';
import { Modal } from '../Modal';
import { useAuthBlobUrl } from '../SecureImage';
import { Button } from '../ui/Button';
import { useConfirm } from '../ui/ConfirmDialog';

const TYPES = ['image/jpeg', 'image/png', 'image/webp'];
/** Тот же предел, что у сервера для фото (IMAGES_MAX_UPLOAD_BYTES). */
const MAX_BYTES = 15 * 1024 * 1024;

const day = (iso: string) => new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });

function ScanThumb({ scan, index, admin, onOpen, onRemove, busy }: {
  scan: BookletScan; index: number; admin: boolean; onOpen: () => void; onRemove?: () => void; busy?: boolean;
}) {
  const src = useAuthBlobUrl(scan.thumbnailUrl);
  const frame = admin ? 'border-line bg-surface-3' : 'border-vol-line bg-vol-bg';
  return (
    <li className="relative">
      <button type="button" onClick={onOpen} aria-label={`Открыть страницу ${index + 1}`}
        className={`block aspect-[3/4] w-full overflow-hidden rounded-xl border ${frame} transition hover:opacity-90`}>
        {src ? <img src={src} alt={`Страница ${index + 1}`} className="h-full w-full object-cover" />
          : <span className="grid h-full place-items-center text-xs opacity-60">…</span>}
      </button>
      <span className={`mt-1 block text-center text-[11px] ${admin ? 'text-ink-400' : 'text-vol-faint'}`}>Стр. {index + 1} · {day(scan.uploadedAt)}</span>
      {onRemove && (
        <button type="button" onClick={onRemove} disabled={busy} aria-label={`Удалить страницу ${index + 1}`} title="Удалить страницу"
          className="absolute right-1.5 top-1.5 grid h-7 w-7 place-items-center rounded-full bg-white/95 text-[12px] text-vol-warn shadow disabled:opacity-50">
          <i className={busy ? 'fas fa-spinner fa-spin' : 'fas fa-trash-alt'} aria-hidden />
        </button>
      )}
    </li>
  );
}

function ScanViewer({ scan, index, onClose }: { scan: BookletScan; index: number; onClose: () => void }) {
  const src = useAuthBlobUrl(scan.url);
  return (
    <Modal isOpen onClose={onClose} title={`Скан книжки, страница ${index + 1}`} maxWidth="max-w-3xl">
      {src ? (
        <div className="space-y-3">
          <img src={src} alt={`Скан книжки, страница ${index + 1}`} className="max-h-[75vh] w-full rounded-lg object-contain" />
          <a href={src} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline">
            <i className="fas fa-up-right-from-square" aria-hidden />Открыть в полном размере
          </a>
        </div>
      ) : <p className="py-10 text-center text-sm opacity-60">Загрузка…</p>}
    </Modal>
  );
}

/**
 * Страницы скана бумажной книжки миниатюрами; нажатие открывает страницу крупно. Картинки не публичные и
 * загружаются запросом с токеном. Используется в профиле (с удалением) и в админке книжек (только просмотр).
 */
export function BookletScanGallery({ scans, admin = false, onRemove, busyId }: {
  scans: BookletScan[]; admin?: boolean; onRemove?: (scan: BookletScan) => void; busyId?: string | null;
}) {
  const [open, setOpen] = useState<number | null>(null);
  if (scans.length === 0) return null;
  return (
    <>
      <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
        {scans.map((s, i) => (
          <ScanThumb key={s.id} scan={s} index={i} admin={admin} onOpen={() => setOpen(i)}
            onRemove={onRemove ? () => onRemove(s) : undefined} busy={busyId === s.id} />
        ))}
      </ul>
      {open !== null && scans[open] && <ScanViewer scan={scans[open]} index={open} onClose={() => setOpen(null)} />}
    </>
  );
}

/**
 * Настройки профиля → «Скан бумажной книжки». Для тех, у кого книжка уже есть на бумаге: человек фотографирует или
 * сканирует титульный лист и страницы с отметками, администратор книжек сверяет данные и вносит книжку на сайт с её
 * настоящим номером. Страницы сохраняются сразу (без кнопки «Сохранить»), видны только самому человеку и
 * администраторам книжек.
 */
export function BookletScansPanel() {
  const { notify } = useNotification();
  const confirm = useConfirm();
  const input = useRef<HTMLInputElement>(null);
  const [scans, setScans] = useState<BookletScan[] | null>(null);
  const [max, setMax] = useState(6);
  const [hasBooklet, setHasBooklet] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  // Сбой загрузки — не «сканов нет»: иначе человек загрузит страницы заново.
  const [loadFailed, setLoadFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      const state = await bookletApi.state();
      setScans(state.scans ?? []);
      setMax(state.maxScans ?? 6);
      setHasBooklet(!!state.booklet);
      setLoadFailed(false);
    } catch { setLoadFailed(true); }
  }, []);
  const retry = () => { setLoadFailed(false); void load(); };
  useEffect(() => { void load(); }, [load]);

  const pick = async (files: FileList | null) => {
    if (!files || files.length === 0 || scans === null) return;
    const room = max - scans.length;
    const list = Array.from(files);
    if (list.length > room) notify(`Можно загрузить ещё ${room} из ${max} страниц: лишние файлы пропущены.`, 'info');
    setUploading(true);
    try {
      for (const file of list.slice(0, Math.max(0, room))) {
        if (!TYPES.includes(file.type)) { notify(`«${file.name}»: подойдёт JPG, PNG или WebP`, 'error'); continue; }
        if (file.size > MAX_BYTES) { notify(`«${file.name}»: файл больше 15 МБ`, 'error'); continue; }
        setScans(await bookletApi.addScan(file));
      }
      notify('Скан сохранён. Администратор сверит данные и внесёт книжку в ваш профиль.');
    } catch (err) {
      notify(mapApiError(err), 'error');
      void load();
    } finally {
      setUploading(false);
      if (input.current) input.current.value = '';
    }
  };

  const remove = async (scan: BookletScan) => {
    if (!(await confirm({ message: 'Удалить эту страницу скана?', confirmLabel: 'Удалить', danger: true }))) return;
    setBusyId(scan.id);
    try { setScans(await bookletApi.removeScan(scan.id)); }
    catch (err) { notify(mapApiError(err), 'error'); }
    finally { setBusyId(null); }
  };

  const full = scans !== null && scans.length >= max;
  return (
    <section id="profile-booklet-scans" aria-labelledby="pf-scans-title" className="scroll-mt-24 space-y-4 rounded-panel border border-vol-line bg-vol-bg/60 p-3 sm:p-5">
      <div>
        <h2 id="pf-scans-title" className="vol-h3 flex items-center gap-2"><i className="fas fa-id-card text-base text-primary" aria-hidden />Скан бумажной книжки</h2>
        <p className="vol-text-sm mt-1">
          {hasBooklet
            ? 'Книжка уже внесена в ваш профиль. Здесь можно хранить скан бумажной книжки — его видят только администраторы книжек.'
            : 'Если у вас уже есть бумажная добровольческая книжка, сфотографируйте или отсканируйте титульный лист и страницы с отметками. Администратор сверит данные и внесёт книжку в ваш профиль с её номером.'}
        </p>
        <p className="mt-1 text-meta text-vol-faint">JPG, PNG или WebP до 15 МБ, до {max} страниц. Снимайте при хорошем свете, чтобы номер и ФИО читались. Скан видите только вы и администраторы книжек.</p>
      </div>

      {scans === null && loadFailed ? (
        <p className="text-meta text-vol-muted" role="alert">
          Не удалось загрузить сканы. <button type="button" className="press-flat font-semibold text-primary underline" onClick={retry}>Повторить</button>
        </p>
      ) : scans === null ? <p className="text-meta text-vol-faint">Загрузка…</p> : (
        <>
          <BookletScanGallery scans={scans} onRemove={remove} busyId={busyId} />
          <div className="flex flex-wrap items-center gap-3">
            <input ref={input} type="file" accept={TYPES.join(',')} multiple hidden onChange={e => void pick(e.target.files)} />
            <Button type="button" variant="secondary" loading={uploading} disabled={full} onClick={() => input.current?.click()}>
              <i className="fas fa-camera" aria-hidden />{scans.length === 0 ? 'Загрузить скан' : 'Добавить страницу'}
            </Button>
            <span className="text-meta text-vol-faint" role="status" aria-live="polite">
              {scans.length > 0 ? `Загружено страниц: ${scans.length} из ${max}` : ''}{full ? ' — больше не поместится' : ''}
            </span>
          </div>
        </>
      )}
    </section>
  );
}
