import { forwardRef, useEffect, useImperativeHandle, useState } from 'react';
import axios from 'axios';
import { usersApi } from '../../api/users';
import { useAuth } from '../../context/AuthContext';
import { useNotification } from '../../context/NotificationContext';
import { Button } from '../ui/Button';
import { useConfirm } from '../ui/ConfirmDialog';
import { PhotoField, type PhotoSelection } from '../PhotoField';
import { useAuthBlobUrl } from '../SecureImage';

const errorText = (err: unknown, fallback: string) =>
  axios.isAxiosError(err) && typeof err.response?.data?.error === 'string' ? err.response.data.error : fallback;

/**
 * Аватар с выбором квадратной области. Новое фото сначала проверяет модератор: до одобрения его видите только вы,
 * остальным показывается инициал. Смена только кадра повторной проверки не требует.
 *
 * В настройках профиля панель встроена в общую форму (`embedded`): своих кнопок она не показывает, фото сохраняет
 * общая кнопка «Сохранить» под панелью через `ref.save()`, а об изменениях сообщает через `onDirtyChange`.
 */
export interface AvatarPanelHandle {
  /** Сохраняет выбранное фото. true — сохранено или сохранять нечего, false — ошибка или удаление не подтверждено. */
  save: () => Promise<boolean>;
  reset: () => void;
}

interface Props { embedded?: boolean; onDirtyChange?: (dirty: boolean) => void; }

export const AvatarPanel = forwardRef<AvatarPanelHandle, Props>(function AvatarPanel({ embedded = false, onDirtyChange }, ref) {
  const { user, refreshUser } = useAuth();
  const { notify } = useNotification();
  const [selection, setSelection] = useState<PhotoSelection | null>(null);
  const [busy, setBusy] = useState(false);
  const confirm = useConfirm();

  // Свой аватар (в том числе ещё не одобренный) отдаётся только с токеном — загружаем его как blob.
  const own = useAuthBlobUrl(user?.avatarPreviewUrl, user?.avatarStatus);
  const hasOwn = !!user?.avatarPreviewUrl;

  const dirty = !!selection && (!!selection.file || !!selection.removed || !!selection.crop || !!selection.cropReset);

  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);

  const save = async (): Promise<boolean> => {
    if (!selection || !dirty) return true;
    if (busy) return false;
    if (selection.removed && !(await confirm({ message: 'Удалить аватар? Вернуть это фото можно будет только повторной загрузкой, и оно снова пройдёт проверку.', confirmLabel: 'Удалить', danger: true }))) return false;
    setBusy(true);
    try {
      if (selection.removed) {
        await usersApi.deleteAvatar();
        notify('Аватар удалён');
      } else if (selection.file) {
        await usersApi.uploadAvatar(selection.file, selection.crop);
        notify('Фото загружено и отправлено на проверку. Остальные увидят его после одобрения.', 'info');
      } else if (selection.crop) {
        await usersApi.setAvatarCrop(selection.crop);
        notify('Область показа сохранена');
      }
      setSelection(null);
      await refreshUser();
      return true;
    } catch (err) {
      notify(errorText(err, 'Не удалось сохранить аватар. Попробуйте другой файл.'), 'error');
      return false;
    } finally { setBusy(false); }
  };

  useImperativeHandle(ref, () => ({ save, reset: () => setSelection(null) }));

  return (
    <div className="border-t border-vol-line pt-6">
      <h2 className="vol-h3 mb-4">Аватар</h2>
      <PhotoField purpose="avatar" selection={selection} onChange={setSelection}
        existingUrl={hasOwn ? own : null} existingCrop={user?.avatarCrop ?? null} disabled={busy}
        hint="Выберите квадратную область — её увидят другие пользователи" />
      {user?.avatarStatus === 'Pending' && !selection && (
        <p className="mt-3 rounded-control border border-amber-200 bg-amber-50 px-3 py-2 text-ctrl text-amber-800">
          <i className="fas fa-hourglass-half mr-1.5" aria-hidden />Фото на проверке у модератора — другим пользователям оно пока не показывается.
        </p>
      )}
      {dirty && !embedded && (
        <div className="mt-4 flex flex-wrap gap-3">
          <Button size="lg" onClick={() => void save()} loading={busy}>{busy ? 'Сохранение…' : 'Сохранить фото'}</Button>
          <Button size="lg" variant="secondary" onClick={() => setSelection(null)} disabled={busy}>Отмена</Button>
        </div>
      )}
    </div>
  );
});
