import { ProfileMenu } from './ProfileMenu';

export const COVER_MAX_BYTES = 10 * 1024 * 1024;
export const COVER_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/**
 * Карандаш поверх обложки для владельца (как у фото профиля). На компьютере виден только при наведении на обложку,
 * на телефоне — всегда. Есть своя обложка — открывает меню: «Изменить обложку», «Изменить кадр», «Убрать обложку»;
 * нет — сразу открывает редактор. Сам редактор и отправка — у страницы профиля.
 */
export function CoverEditButton({ hasCustom, busy, onPick, onCrop, onRemove }: {
  hasCustom: boolean; busy?: boolean; onPick: () => void; onCrop: () => void; onRemove: () => void;
}) {
  if (busy) {
    return (
      <button type="button" className="vol-photo-btn is-round" disabled aria-label="Обложка сохраняется">
        <i className="fas fa-spinner fa-spin" aria-hidden />
      </button>
    );
  }
  if (!hasCustom) {
    return (
      <button type="button" className="vol-photo-btn is-round" onClick={onPick} aria-label="Загрузить обложку" title="Загрузить обложку">
        <i className="fas fa-pen" aria-hidden />
      </button>
    );
  }
  return (
    <ProfileMenu label="Изменить обложку" icon="fa-pen" buttonClassName="vol-photo-btn is-round" items={[
      { key: 'pick', label: 'Изменить обложку', icon: 'fa-camera', onSelect: onPick },
      { key: 'crop', label: 'Изменить кадр', icon: 'fa-crop-simple', onSelect: onCrop },
      { key: 'remove', label: 'Убрать обложку', icon: 'fa-trash-can', onSelect: onRemove, danger: true },
    ]} />
  );
}
