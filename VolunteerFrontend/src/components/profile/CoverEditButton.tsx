import { useRef } from 'react';

export const COVER_MAX_BYTES = 10 * 1024 * 1024;
export const COVER_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/**
 * Кнопки поверх обложки для владельца: «Изменить обложку» (выбор файла) и «Убрать» для своей обложки.
 * Проверка формата и размера — в onPick у страницы, чтобы сообщение об ошибке было одним на весь профиль.
 */
export function CoverEditButton({ hasCustom, busy, onPick, onRemove }: {
  hasCustom: boolean; busy?: boolean; onPick: (file: File) => void; onRemove: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="flex items-center gap-2">
      <input ref={input} type="file" accept={COVER_TYPES.join(',')} className="sr-only" tabIndex={-1} aria-hidden
        onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onPick(f); }} />
      <button type="button" className="vol-photo-btn" onClick={() => input.current?.click()} disabled={busy}>
        {busy ? <i className="fas fa-spinner fa-spin" aria-hidden /> : <i className="fas fa-camera" aria-hidden />}
        <span className="max-sm:sr-only">{hasCustom ? 'Изменить обложку' : 'Загрузить обложку'}</span>
      </button>
      {hasCustom && !busy && (
        <button type="button" className="vol-photo-btn" onClick={onRemove} aria-label="Убрать обложку" title="Убрать обложку">
          <i className="fas fa-trash-can" aria-hidden />
        </button>
      )}
    </div>
  );
}
