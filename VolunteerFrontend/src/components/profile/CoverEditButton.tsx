export const COVER_MAX_BYTES = 10 * 1024 * 1024;
export const COVER_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/**
 * Кнопки поверх обложки для владельца: «Изменить обложку» (выбор файла и области в редакторе фото),
 * «Кадр» (поменять область уже загруженной обложки) и «Убрать». Сам редактор и отправка — у страницы профиля.
 */
export function CoverEditButton({ hasCustom, busy, onPick, onCrop, onRemove }: {
  hasCustom: boolean; busy?: boolean; onPick: () => void; onCrop: () => void; onRemove: () => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <button type="button" className="vol-photo-btn" onClick={onPick} disabled={busy}>
        {busy ? <i className="fas fa-spinner fa-spin" aria-hidden /> : <i className="fas fa-camera" aria-hidden />}
        <span className="max-sm:sr-only">{hasCustom ? 'Изменить обложку' : 'Загрузить обложку'}</span>
      </button>
      {hasCustom && !busy && (
        <>
          <button type="button" className="vol-photo-btn" onClick={onCrop} aria-label="Изменить кадр обложки" title="Изменить кадр обложки">
            <i className="fas fa-crop-simple" aria-hidden />
            <span className="max-sm:sr-only">Кадр</span>
          </button>
          <button type="button" className="vol-photo-btn" onClick={onRemove} aria-label="Убрать обложку" title="Убрать обложку">
            <i className="fas fa-trash-can" aria-hidden />
          </button>
        </>
      )}
    </div>
  );
}
