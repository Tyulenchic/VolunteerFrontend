import { useEffect, useRef, useState } from 'react';
import { Modal } from './Modal';
import { useAdminScope } from './ui/AdminScope';
import { Button } from './ui/Button';
import { useSecureSrc } from './SecureImage';
import {
  CroppedImage, ImageCropper, PURPOSES, defaultRect, defaultTileRect, fromApiCrop, readAndCheck, toApiCrop,
  type CropRect, type ImagePurpose,
} from './ImageCropper';
import { imagesApi } from '../api/images';
import type { ImageCropDto } from '../types/organization';

/**
 * Выбор фото с кадрированием для всех форм (мероприятие, новость, организация, публикация, аватар).
 * Файл НЕ отправляется при выборе: форма хранит выбор (PhotoSelection) и отправляет фото вместе с сохранением
 * сущности — для новой сущности через «черновую» загрузку (imagesApi.stage → imageId), для существующей — её методом.
 * Поэтому загрузить фото можно до того, как у мероприятия появился идентификатор.
 */
export interface PhotoSelection {
  /** Новый файл; null — файл прежний, меняется только кадр. */
  file: File | null;
  /** Выбранный кадр (доли 0…1); null — без кадрирования. */
  crop: ImageCropDto | null;
  /** Кадр для плитки 4:5 (мероприятие, новость); null — не выбран, плитка берёт центр основного кадра. */
  tileCrop?: ImageCropDto | null;
  /** Локальный адрес нового файла для показа (data URL). */
  previewSrc: string | null;
  /** Пользователь убрал существующее фото. */
  removed?: boolean;
  /** Кадр сохранённого фото сброшен: показывать целиком (DELETE …/image/crop). */
  cropReset?: boolean;
}

/** Отправляет выбранный файл «черновой» загрузкой и возвращает imageId + кадр для создания сущности. */
export async function stagePhoto(selection: PhotoSelection | null): Promise<{ imageId: string; crop: ImageCropDto | null; tileCrop: ImageCropDto | null } | null> {
  if (!selection?.file || selection.removed) return null;
  const staged = await imagesApi.stage(selection.file);
  return { imageId: staged.id, crop: selection.crop, tileCrop: selection.tileCrop ?? null };
}

/**
 * Сохраняет фото существующей записи тем, что изменилось: новый файл (и его кадры), только кадры, удаление или сброс.
 * api — методы мероприятия или новости.
 */
export async function savePhotoChanges<T>(photo: PhotoSelection | null, hasSaved: boolean, api: {
  upload: (file: File, crop: ImageCropDto | null) => Promise<T>;
  remove: () => Promise<unknown>;
  setCrop: (crop: ImageCropDto) => Promise<T>;
  resetCrop: () => Promise<T>;
  setTileCrop?: (crop: ImageCropDto) => Promise<T>;
  resetTileCrop?: () => Promise<T>;
}): Promise<void> {
  if (!photo) return;
  if (photo.file) {
    await api.upload(photo.file, photo.crop);
    // новый файл сбрасывает кадр плитки на сервере — задаём выбранный заново
    if (photo.tileCrop && api.setTileCrop) await api.setTileCrop(photo.tileCrop);
  } else if (photo.removed) {
    await api.remove();
  } else if (hasSaved && photo.cropReset) {
    await api.resetCrop();
    if (api.resetTileCrop) await api.resetTileCrop();
  } else if (hasSaved && (photo.crop || photo.tileCrop)) {
    if (photo.crop) await api.setCrop(photo.crop);
    if (photo.tileCrop && api.setTileCrop) await api.setTileCrop(photo.tileCrop);
  }
}

interface FieldProps {
  purpose: ImagePurpose;
  label?: string;
  selection: PhotoSelection | null;
  onChange: (value: PhotoSelection | null) => void;
  /** Фото, которое уже сохранено на сервере (при редактировании). */
  existingUrl?: string | null;
  existingCrop?: ImageCropDto | null;
  existingTileCrop?: ImageCropDto | null;
  disabled?: boolean;
  /** Можно ли удалить сохранённое фото. Если нет, «Убрать» отменяет только что выбранный файл, а сохранённое фото остаётся. */
  removable?: boolean;
  hint?: string;
}

export function PhotoField({ purpose, label, selection, onChange, existingUrl, existingCrop, existingTileCrop, disabled, removable = true, hint }: FieldProps) {
  const admin = useAdminScope();
  const cfg = PURPOSES[purpose];
  const [editing, setEditing] = useState<'pick' | 'crop' | null>(null);

  const showExisting = !selection?.removed && !selection?.previewSrc && !!existingUrl;
  const src = selection?.previewSrc ?? (selection?.removed ? null : existingUrl) ?? null;
  const crop = selection ? selection.crop : (existingCrop ?? null);
  const tileCrop = selection ? (selection.tileCrop ?? null) : (existingTileCrop ?? null);
  const has = !!src;

  const t = admin
    ? { label: 'text-ink-400', muted: 'text-ink-400', box: 'border-line bg-surface-3' }
    : { label: 'text-gray-700', muted: 'text-gray-500', box: 'border-gray-200 bg-gray-50' };

  return (
    <div>
      {label && <p className={`text-sm mb-2 ${t.label}`}>{label}</p>}
      <div className="flex items-start gap-4">
        <div className={`shrink-0 border ${t.box} ${cfg.round ? 'rounded-full' : 'rounded-xl'} overflow-hidden`}
          style={{ width: cfg.aspect >= 2 ? 192 : cfg.round ? 96 : 144 }}>
          <CroppedImage src={src} crop={crop} aspect={cfg.aspect} round={cfg.round} alt=""
            placeholder={purpose === 'booklet' || purpose === 'avatar' ? <i className="fas fa-user text-4xl" aria-hidden /> : undefined} />
        </div>
        <div className="flex flex-col gap-2 min-w-0">
          <Button type="button" variant="secondary" size="sm" disabled={disabled} onClick={() => setEditing('pick')}>
            <i className="fas fa-image" aria-hidden /> {has ? 'Заменить фото' : 'Выбрать фото'}
          </Button>
          {has && (
            <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => setEditing('crop')}>
              <i className="fas fa-crop-simple" aria-hidden /> Изменить кадр
            </Button>
          )}
          {has && (crop || tileCrop) && (
            <Button type="button" variant="ghost" size="sm" disabled={disabled}
              onClick={() => onChange({ file: selection?.file ?? null, crop: null, tileCrop: null, previewSrc: selection?.previewSrc ?? null, removed: false, cropReset: !selection?.file })}>
              <i className="fas fa-expand" aria-hidden /> Сбросить кадр
            </Button>
          )}
          {has && (removable || !showExisting) && (
            <Button type="button" variant="ghost" size="sm" disabled={disabled}
              onClick={() => onChange(removable && (showExisting || selection?.previewSrc) ? { file: null, crop: null, previewSrc: null, removed: !!existingUrl } : null)}>
              <i className="fas fa-trash" aria-hidden /> Убрать
            </Button>
          )}
          <p className={`text-xs ${t.muted}`}>{(hint ?? cfg.note).replace(/[\s.]+$/, '')}. JPEG, PNG или WebP до 15 МБ — сервер сам сожмёт фото.</p>
        </div>
      </div>

      {editing && (
        <PhotoEditorModal
          purpose={purpose}
          mode={editing}
          currentSrc={src}
          currentCrop={crop}
          currentTileCrop={tileCrop}
          onClose={() => setEditing(null)}
          onApply={(result) => {
            setEditing(null);
            if (result.file) onChange({ file: result.file, crop: result.crop, tileCrop: result.tileCrop, previewSrc: result.previewSrc });
            else onChange({ file: selection?.file ?? null, crop: result.crop, tileCrop: result.tileCrop, previewSrc: selection?.previewSrc ?? null, removed: false });
          }}
        />
      )}
    </div>
  );
}

interface EditorProps {
  purpose: ImagePurpose;
  /** pick — выбрать файл и кадр; crop — только поменять кадр у уже выбранного/сохранённого фото. */
  mode: 'pick' | 'crop';
  currentSrc: string | null;
  currentCrop: ImageCropDto | null;
  /** Сохранённый кадр плитки 4:5 (только у назначений с cfg.tile). */
  currentTileCrop?: ImageCropDto | null;
  onClose: () => void;
  onApply: (result: { file: File | null; crop: ImageCropDto; tileCrop: ImageCropDto | null; previewSrc: string | null }) => void;
}

type Frame = 'main' | 'tile';

/** Окно выбора файла и области показа. У мероприятия и новости два кадра: основной (16:10) и для плитки 4:5. */
export function PhotoEditorModal({ purpose, mode, currentSrc, currentCrop, currentTileCrop = null, onClose, onApply }: EditorProps) {
  const admin = useAdminScope();
  const cfg = PURPOSES[purpose];
  const tile = cfg.tile;
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [rect, setRect] = useState<CropRect | null>(null);
  const [tileRect, setTileRect] = useState<CropRect | null>(null);
  const [frame, setFrame] = useState<Frame>('main');
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  /** Кадры для только что открытой картинки: сохранённые или по умолчанию. Вертикальное фото сразу открывается на плитке. */
  const start = (w: number, h: number, main: CropRect | null, tileSaved: CropRect | null) => {
    const m = main ?? defaultRect(w, h, cfg.aspect, purpose === 'avatar' ? 0.3 : 0.5);
    setSize({ w, h });
    setRect(m);
    if (tile) {
      setTileRect(tileSaved ?? defaultTileRect(w, h, tile.aspect, m));
      setFrame(h > w ? 'tile' : 'main');
    }
  };

  // Режим «только кадр»: исходная картинка — текущая (возможно, непубличная, поэтому через запасной путь с токеном).
  const secure = useSecureSrc(mode === 'crop' ? currentSrc : null);
  useEffect(() => {
    if (mode !== 'crop' || !secure.src) return;
    const img = new Image();
    img.onload = () => {
      setSrc(secure.src);
      start(img.naturalWidth, img.naturalHeight, currentCrop ? fromApiCrop(currentCrop) : null, currentTileCrop ? fromApiCrop(currentTileCrop) : null);
    };
    img.onerror = () => { if (secure.src === currentSrc) secure.onError(); };
    img.src = secure.src;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, secure.src]);

  const choose = async (picked: File | undefined | null) => {
    if (!picked) return;
    setError(null);
    const check = await readAndCheck(picked, purpose);
    if (!check.ok) { setError(check.error); return; }
    setFile(picked);
    setSrc(check.src);
    setWarning(check.warning);
    start(check.width, check.height, null, null);
  };

  const t = admin
    ? { muted: 'text-ink-400', warn: 'text-warning-700', err: 'text-danger-700', zone: 'border-line-strong hover:bg-surface-3',
        tabs: 'bg-surface-3 border-line', tabOn: 'bg-surface text-ink-900 shadow-sm', tabOff: 'text-ink-500 hover:text-ink-900',
        ring: 'ring-brand-500', note: 'border-brand-500/30 bg-brand-500/10 text-ink-700' }
    : { muted: 'text-gray-500', warn: 'text-amber-700', err: 'text-red-600', zone: 'border-gray-300 hover:bg-gray-50',
        tabs: 'bg-gray-100 border-gray-200', tabOn: 'bg-white text-gray-900 shadow-sm', tabOff: 'text-gray-500 hover:text-gray-900',
        ring: 'ring-blue-600', note: 'border-blue-200 bg-blue-50 text-gray-700' };

  const ready = !!src && !!size && !!rect && (!tile || !!tileRect);
  const onTile = !!tile && frame === 'tile';
  const vertical = !!size && size.h > size.w;

  const frameTabs: { key: Frame; label: string; hint: string }[] = tile ? [
    { key: 'main', label: 'Карточка и билеты', hint: '16:10' },
    { key: 'tile', label: tile.label.replace(/\s*\d+:\d+$/, ''), hint: '4:5' },
  ] : [];

  /** Превью: щелчок переключает на кадр, из которого оно собрано; текущий кадр подсвечен. */
  const preview = (key: string, label: string | null, aspect: number, from: Frame, width: string) => {
    const r = from === 'tile' ? tileRect : rect;
    if (!r || !src) return null;
    const active = tile && frame === from;
    const body = <CroppedImage src={src} crop={toApiCrop(r)} aspect={aspect} round={cfg.round} />;
    return (
      <figure key={key} style={{ width }}>
        {tile ? (
          <button type="button" onClick={() => setFrame(from)} aria-pressed={frame === from}
            title={from === 'tile' ? 'Настроить кадр плитки' : 'Настроить кадр карточки и билетов'}
            className={`block w-full rounded-xl transition ${active ? `ring-2 ring-offset-2 ring-offset-transparent ${t.ring}` : 'opacity-80 hover:opacity-100'}`}>
            {body}
          </button>
        ) : body}
        {label && <figcaption className={`mt-1 text-[11px] leading-tight ${t.muted}`}>{label}</figcaption>}
      </figure>
    );
  };

  return (
    <Modal isOpen onClose={onClose} title={mode === 'crop' ? 'Область показа' : `Фото: ${cfg.label.toLowerCase()}`} maxWidth="max-w-3xl">
      <div className="space-y-4">
        {!ready && mode === 'pick' && (
          <div
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => { e.preventDefault(); setDragging(false); void choose(e.dataTransfer.files?.[0]); }}
            className={`border-2 border-dashed rounded-xl p-8 text-center transition ${t.zone} ${dragging ? 'ring-2 ring-offset-2 ring-brand-500' : ''}`}
          >
            <i className="fas fa-cloud-arrow-up text-3xl mb-3" aria-hidden />
            <p className="font-medium mb-1">Перетащите фото сюда или выберите на устройстве</p>
            <p className={`text-xs mb-4 ${t.muted}`}>JPEG, PNG или WebP, до 15 МБ. {cfg.note}.{tile && ' Подойдёт и вертикальное фото: для плитки 4:5 у него свой кадр.'}</p>
            <Button type="button" onClick={() => input.current?.click()}>Выбрать файл</Button>
            <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void choose(f); }} />
          </div>
        )}
        {!ready && mode === 'crop' && <p className={`text-sm ${t.muted}`}>Загрузка изображения…</p>}

        {ready && src && size && rect && (
          <>
            {tile && (
              <div role="tablist" aria-label="Какой кадр настраивать" className={`inline-flex rounded-xl border p-1 ${t.tabs}`}>
                {frameTabs.map(f => (
                  <button key={f.key} type="button" role="tab" aria-selected={frame === f.key} onClick={() => setFrame(f.key)}
                    className={`rounded-lg px-3 py-1.5 text-[13px] font-medium transition ${frame === f.key ? t.tabOn : t.tabOff}`}>
                    {f.label} <span className="tabular-nums opacity-70">· {f.hint}</span>
                  </button>
                ))}
              </div>
            )}
            <p className={`text-sm ${t.muted}`}>
              {tile
                ? onTile
                  ? 'Кадр для вида «Плитка 4:5» на страницах мероприятий и новостей — высокий, как пост в Instagram. '
                  : 'Кадр для карточки и билетов — широкий. '
                : ''}
              Передвиньте рамку и потяните за уголок — в {purpose === 'avatar' || purpose === 'orgLogo' ? 'круге' : 'рамке'} останется то, что увидят посетители.
              Клавиатура: стрелки — двигать, «+» и «−» — размер.
            </p>
            {tile && vertical && !onTile && (
              <p className={`rounded-lg border px-3 py-2 text-xs ${t.note}`}>
                <i className="fas fa-mobile-screen mr-1.5" aria-hidden />
                Фото вертикальное: в широкой карточке видна только полоса. Целиком оно показывается в плитке 4:5 —
                проверьте её кадр на вкладке «Плитка».
              </p>
            )}
            <div className="flex flex-col md:flex-row gap-5 items-start">
              <div className="min-w-0 w-full flex-1 flex justify-center">
                {/* key: при смене кадра рамка пересоздаётся с его пропорциями */}
                {onTile && tile && tileRect
                  ? <ImageCropper key="tile" src={src} naturalWidth={size.w} naturalHeight={size.h} aspect={tile.aspect} rect={tileRect} onChange={setTileRect} />
                  : <ImageCropper key="main" src={src} naturalWidth={size.w} naturalHeight={size.h} aspect={cfg.aspect} rect={rect} onChange={setRect} round={cfg.round} />}
              </div>
              {/* Предпросмотр тем же компонентом, что и на сайте, — совпадает с результатом после сохранения. */}
              <div className={`w-full shrink-0 ${tile ? "md:w-[15.5rem]" : "md:w-44"}`} aria-label="Предпросмотр" role="group">
                <p className={`text-xs mb-2 ${t.muted}`}>Так увидят посетители{tile && <> · <span className="whitespace-nowrap">щелчок — настроить</span></>}</p>
                <div className="flex flex-wrap items-start gap-3">
                  {preview('card', cfg.previews ? 'Карточка' : null, cfg.aspect, 'main', cfg.previews ? '7rem' : '8rem')}
                  {cfg.previews?.map(pv => preview(pv.label, pv.label, pv.aspect, 'main', pv.aspect < 1 ? '4.5rem' : '7rem'))}
                  {tile && preview('tile', tile.label, tile.aspect, 'tile', '6.5rem')}
                </div>
              </div>
            </div>
            {warning && <p className={`text-xs ${t.warn}`}><i className="fas fa-triangle-exclamation mr-1" aria-hidden />{warning}</p>}
          </>
        )}

        {error && <p role="alert" className={`text-sm ${t.err}`}>{error}</p>}

        <div className="flex justify-between gap-2 pt-1">
          {mode === 'pick' && ready
            ? <Button type="button" variant="ghost" onClick={() => { setSrc(null); setSize(null); setRect(null); setTileRect(null); setFile(null); setWarning(null); }}>Выбрать другой файл</Button>
            : <span />}
          <div className="flex gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>Отмена</Button>
            <Button type="button" disabled={!ready}
              onClick={() => rect && onApply({ file, crop: toApiCrop(rect), tileCrop: tile && tileRect ? toApiCrop(tileRect) : null, previewSrc: file ? src : null })}>
              Применить
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
