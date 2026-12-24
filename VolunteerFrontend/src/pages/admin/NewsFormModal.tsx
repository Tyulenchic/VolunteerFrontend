import { useEffect, useRef, useState } from 'react';
import { Modal } from '../../components/Modal';
import { Spinner } from '../../components/Spinner';
import { ErrorState } from '../../components/ui/PageStates';
import { PhotoField, savePhotoChanges, stagePhoto, type PhotoSelection } from '../../components/PhotoField';
import { adminApi } from '../../api/admin';
import { newsApi } from '../../api/news';
import { FormError } from '../../components/ui/FormError';
import { useCloseGuard } from '../../hooks/useCloseGuard';
import { useNotification } from '../../context/NotificationContext';
import { adminErrorMessage } from '../../utils/adminErrors';
import type { AdminNewsListDto } from '../../types/admin';
import { fromDatetimeLocal, toDatetimeLocal } from '../../utils/datetimeLocal';
import { SchedulePublicationField } from '../../components/admin/SchedulePublicationField';

/** Предел длины категории, как в API новостей. */
const NEWS_CATEGORY_MAX = 50;

interface NewsFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  news?: AdminNewsListDto | null;
}

const EMPTY_FORM = { title: '', content: '', excerpt: '', category: '' };

export function NewsFormModal({ isOpen, onClose, onSuccess, news }: NewsFormModalProps) {
  const { notify } = useNotification();
  const [loading, setLoading] = useState(false);
  const [loadingDetails, setLoadingDetails] = useState(false);
  // Полные данные не загрузились: форма закрыта, иначе сохранение стёрло бы поля, которых в списке нет.
  const [detailsFailed, setDetailsFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const [formData, setFormData] = useState(EMPTY_FORM);
  // С чем форма открылась (или что загрузилось с сервера): по этому видно, есть ли несохранённое.
  const baseline = useRef(EMPTY_FORM);

  // Запланированная публикация черновика (datetime-local); savedPublishAt — что уже сохранено на сервере.
  const [publishAt, setPublishAt] = useState('');
  const [savedPublishAt, setSavedPublishAt] = useState('');
  const canSchedule = !news || news.status === 'Draft';

  const [currentImageUrl, setCurrentImageUrl] = useState<string | null>(null);
  const [currentImageCrop, setCurrentImageCrop] = useState<import('../../types/organization').ImageCropDto | null>(null);
  const [currentTileCrop, setCurrentTileCrop] = useState<import('../../types/organization').ImageCropDto | null>(null);
  const [photo, setPhoto] = useState<PhotoSelection | null>(null);

  useEffect(() => {
    let alive = true; // ignore the details response if the modal was closed / switched to another item meanwhile
    if (news && isOpen) {
      // сразу показываем то, что уже есть в списке...
      baseline.current = { ...EMPTY_FORM, title: news.title };
      setFormData(baseline.current);
      setCurrentImageUrl(news.coverImageUrl || null);
      setCurrentImageCrop(null);
      setCurrentTileCrop(null);
      setPhoto(null);
      const listed = toDatetimeLocal(news.scheduledPublishAt);
      setPublishAt(listed);
      setSavedPublishAt(listed);
      setLoadingDetails(true);

      // ...и догружаем полную новость (текст, описание, категорию, обложку)
      newsApi.getById(news.id)
          .then((full) => {
            if (!alive) return;
            baseline.current = {
              title: full.title,
              content: full.content,
              excerpt: full.summary || full.excerpt || '',
              category: full.category || '',
            };
            setFormData(baseline.current);
            setCurrentImageUrl(full.imageUrl || null);
            setCurrentImageCrop(full.imageCrop ?? null);
            setCurrentTileCrop(full.imageTileCrop ?? null);
          })
          .catch((err) => {
            if (!alive) return;
            console.error('Error loading news details:', err);
            setDetailsFailed(true);
          })
          .finally(() => { if (alive) setLoadingDetails(false); });
    } else if (isOpen) {
      baseline.current = EMPTY_FORM;
      setFormData(EMPTY_FORM);
      setCurrentImageUrl(null);
      setCurrentImageCrop(null);
      setCurrentTileCrop(null);
      setPhoto(null);
      setPublishAt('');
      setSavedPublishAt('');
    }
    setError(null);
    setDetailsFailed(false);
    return () => { alive = false; };
  }, [isOpen, news, attempt]);

  const handleChange = (
      e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
  ) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: value,
    }));
  };

  const handleClose = useCloseGuard(
    () => JSON.stringify(formData) !== JSON.stringify(baseline.current) || !!photo || publishAt !== savedPublishAt,
    onClose, loading,
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loadingDetails || detailsFailed) return;
    setError(null);
    setLoading(true);

    try {
      if (!formData.title.trim()) {
        setError('Укажите заголовок новости');
        setLoading(false);
        return;
      }
      if (!formData.content.trim()) {
        setError('Укажите содержание новости');
        setLoading(false);
        return;
      }

      const publishAtIso = canSchedule ? fromDatetimeLocal(publishAt) : null;
      if (canSchedule && publishAt && !publishAtIso) {
        setError('Укажите корректное время публикации');
        setLoading(false);
        return;
      }
      if (publishAtIso && publishAt !== savedPublishAt && new Date(publishAtIso) <= new Date()) {
        setError('Время публикации должно быть в будущем');
        setLoading(false);
        return;
      }

      const payload = {
        title: formData.title,
        content: formData.content,
        // на сервере поле называется summary
        ...(formData.excerpt && { summary: formData.excerpt }),
        // уходит всегда: null — категорию очистили (без поля сервер не узнал бы об этом)
        category: formData.category.trim() || null,
      };

      if (news) {
        await adminApi.updateNews(news.id, payload);
        if (canSchedule && publishAt !== savedPublishAt) {
          if (publishAtIso) await adminApi.scheduleNews(news.id, publishAtIso);
          else await adminApi.unscheduleNews(news.id);
        }
        // Обложка: новый файл, только кадр или удаление.
        await savePhotoChanges(photo, !!currentImageUrl, {
          upload: (file, crop) => adminApi.uploadNewsImage(news.id, file, crop),
          remove: () => adminApi.deleteNewsImage(news.id),
          setCrop: crop => adminApi.setNewsImageCrop(news.id, crop),
          resetCrop: () => adminApi.resetNewsImageCrop(news.id),
          setTileCrop: crop => adminApi.setNewsImageTileCrop(news.id, crop),
          resetTileCrop: () => adminApi.resetNewsImageTileCrop(news.id),
        });
        notify('Новость обновлена');
      } else {
        // Новая новость: обложка загружается заранее и привязывается при создании — идентификатор для этого не нужен.
        const staged = await stagePhoto(photo);
        await adminApi.createNews({
          ...payload,
          ...(staged && { imageId: staged.imageId, imageCrop: staged.crop, ...(staged.tileCrop && { imageTileCrop: staged.tileCrop }) }),
          ...(publishAtIso && { publishAt: publishAtIso }),
        });
        notify(publishAtIso ? 'Новость создана и будет опубликована в назначенное время' : 'Новость создана');
      }

      onSuccess();
      onClose();
    } catch (err: any) {
      console.error('Error:', err);
      console.error('Response status:', err.response?.status);
      console.error('Response data:', err.response?.data);
      setError(adminErrorMessage(err, 'Не удалось сохранить новость. Проверьте данные и попробуйте ещё раз.'));
    } finally {
      setLoading(false);
    }
  };

  return (
      <Modal
          isOpen={isOpen}
          onClose={handleClose}
          title={news ? 'Редактировать новость' : 'Создать новость'}
          maxWidth="max-w-2xl"
      >
        {detailsFailed && (
            <ErrorState message="Не удалось загрузить полные данные новости." onRetry={() => setAttempt(a => a + 1)} />
        )}
        <form onSubmit={handleSubmit} className={detailsFailed ? 'hidden' : 'space-y-4'}>
          <div>
            <label className="block text-[13px] font-medium text-ink-700 mb-1.5">
              Заголовок <span className="text-danger-700">*</span>
            </label>
            <input
                type="text"
                name="title"
                value={formData.title}
                onChange={handleChange}
                placeholder="Заголовок новости"
                className="w-full px-3 py-2 text-sm"
                required
            />
          </div>

          <PhotoField
              purpose="news"
              label="Обложка новости"
              selection={photo}
              onChange={setPhoto}
              existingUrl={currentImageUrl}
              existingCrop={currentImageCrop}
              existingTileCrop={currentTileCrop}
              disabled={loadingDetails}
              hint="Обложку можно выбрать сразу — сохранять новость для этого не нужно"
          />

          <div>
            <label className="block text-[13px] font-medium text-ink-700 mb-1.5">
              Краткое описание
            </label>
            <input
                type="text"
                name="excerpt"
                value={formData.excerpt}
                onChange={handleChange}
                placeholder="Краткое резюме (для списков)"
                maxLength={160}
                className="w-full px-3 py-2 text-sm"
            />
            <p className="text-xs text-ink-400 mt-1">{formData.excerpt.length}/160</p>
          </div>

          <div>
            <label className="block text-[13px] font-medium text-ink-700 mb-1.5">
              Содержание <span className="text-danger-700">*</span>
            </label>
            <textarea
                name="content"
                value={formData.content}
                onChange={handleChange}
                placeholder="Полное содержание новости"
                rows={6}
                className="w-full bg-surface-2 border border-line-strong rounded-lg px-3 py-2 text-ink-900 placeholder-ink-400 focus:outline-none focus:border-brand-500 resize-none"
                required
            />
          </div>

          <div>
            <label className="block text-[13px] font-medium text-ink-700 mb-1.5">
              Категория
            </label>
            <input
                type="text"
                name="category"
                value={formData.category}
                onChange={handleChange}
                placeholder="Например: Полезные советы, Обновления и т.д."
                maxLength={NEWS_CATEGORY_MAX}
                className="w-full px-3 py-2 text-sm"
            />
          </div>

          {canSchedule && (
            <SchedulePublicationField value={publishAt} onChange={setPublishAt} subject="Новость" disabled={loading || loadingDetails} />
          )}

          <FormError>{error}</FormError>

          <div className="flex gap-2 pt-4">
            <button
                type="submit"
                disabled={loading || loadingDetails || detailsFailed}
                className="btn btn-primary flex-1"
            >
              {loading && <Spinner />}
              {news ? 'Сохранить изменения' : 'Создать новость'}
            </button>
            <button
                type="button"
                onClick={handleClose}
                className="btn btn-secondary flex-1"
            >
              Отмена
            </button>
          </div>
        </form>
      </Modal>
  );
}