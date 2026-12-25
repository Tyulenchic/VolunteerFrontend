import { useEffect, useRef, useState } from 'react';
import { Modal } from '../../components/Modal';
import { Spinner } from '../../components/Spinner';
import { ErrorState } from '../../components/ui/PageStates';
import { PhotoField, savePhotoChanges, stagePhoto, type PhotoSelection } from '../../components/PhotoField';
import { useAuth } from '../../context/AuthContext';
import { organizationsApi } from '../../api/organizations';
import { organizerApi } from '../../api/organizer';
import type { OrganizationSummary } from '../../types/organization';
import { adminApi } from '../../api/admin';
import { eventsApi } from '../../api/events';
import { FormError } from '../../components/ui/FormError';
import { useCloseGuard } from '../../hooks/useCloseGuard';
import { useNotification } from '../../context/NotificationContext';
import { adminErrorMessage } from '../../utils/adminErrors';
import type { AdminEventListDto } from '../../types/admin';
import { CATEGORIES } from '../../utils/afisha';
import { useEventCategories } from '../../utils/eventCategories';
import { CategoryPicker } from '../../components/admin/CategoryPicker';
import { fromDatetimeLocal, toDatetimeLocal } from '../../utils/datetimeLocal';
import { SchedulePublicationField } from '../../components/admin/SchedulePublicationField';

interface EventFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  event?: AdminEventListDto | null;
}

/** Ограничения тегов совпадают с серверными (Event.MaxTags / MaxTagLength). */
const MAX_TAGS = 10;
const MAX_TAG_LENGTH = 30;

const EMPTY_FORM = {
  title: '',
  description: '',
  startsAt: '',
  endsAt: '',
  location: '',
  maxParticipants: '',
  category: '',
  tags: [] as string[],
};

export function EventFormModal({ isOpen, onClose, onSuccess, event }: EventFormModalProps) {
  const { notify } = useNotification();
  const { isAdmin } = useAuth();
  const [loading, setLoading] = useState(false);
  const [loadingDetails, setLoadingDetails] = useState(false);
  // Полные данные не загрузились: форма закрыта, иначе сохранение стёрло бы поля, которых в списке нет.
  const [detailsFailed, setDetailsFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const revision = useRef<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [formData, setFormData] = useState(EMPTY_FORM);
  // С чем форма открылась (или что загрузилось с сервера): по этому видно, есть ли несохранённое.
  const baseline = useRef(EMPTY_FORM);

  const [tagsInput, setTagsInput] = useState('');

  // Запланированная публикация черновика (datetime-local); savedPublishAt — что уже сохранено на сервере.
  const [publishAt, setPublishAt] = useState('');
  const [savedPublishAt, setSavedPublishAt] = useState('');
  const canSchedule = !event || event.status === 'Draft';
  // Как в API (EventService::deleteImage): у опубликованного и завершённого мероприятия фото можно заменить, но не удалить.
  const canRemovePhoto = !event || (event.status !== 'Published' && event.status !== 'Completed');

  // Категории: встроенные и добавленные администратором. Пока список не загрузился, показываем встроенные.
  const categories = useEventCategories();
  const categoryOptions = categories.list.length > 0
    ? categories.list
    : CATEGORIES.map(c => ({ value: c.id as string, label: c.label, builtIn: true }));
  const [categoryInvalid, setCategoryInvalid] = useState(false);
  const [currentImageUrl, setCurrentImageUrl] = useState<string | null>(null);
  const [currentImageCrop, setCurrentImageCrop] = useState<import('../../types/organization').ImageCropDto | null>(null);
  const [currentTileCrop, setCurrentTileCrop] = useState<import('../../types/organization').ImageCropDto | null>(null);
  const [photo, setPhoto] = useState<PhotoSelection | null>(null);

  // Организации, от имени которых можно создать мероприятие: администратору — любые, организатору — его собственные.
  const [orgs, setOrgs] = useState<OrganizationSummary[]>([]);
  const [orgsFailed, setOrgsFailed] = useState(false);
  const [organizationId, setOrganizationId] = useState('');
  const [eventOrg, setEventOrg] = useState<OrganizationSummary | null>(null);

  useEffect(() => {
    if (!isOpen || event) return;
    let alive = true;
    const load = isAdmin
      ? organizationsApi.list({ take: 100 }).then(r => r.items.filter(o => o.isActive).map(o => ({
          id: o.id, name: o.name, logoUrl: o.logoUrl, logoThumbnailUrl: o.logoThumbnailUrl, logoCrop: o.logoCrop,
        } as OrganizationSummary)))
      : organizerApi.summary().then(s => s.organizations);
    load.then(list => {
      if (!alive) return;
      setOrgs(list);
      setOrgsFailed(false);
      // у организатора одна организация — выбираем её сразу
      setOrganizationId(!isAdmin && list.length === 1 ? list[0].id : '');
    }).catch(() => { if (alive) { setOrgs([]); setOrgsFailed(true); } });
    return () => { alive = false; };
  }, [isOpen, event, isAdmin]);

  useEffect(() => {
    let alive = true; // ignore the details response if the modal was closed / switched to another event meanwhile
    if (event && isOpen) {
      // сразу показываем то, что уже есть в списке...
      baseline.current = { ...EMPTY_FORM, title: event.title, startsAt: toDatetimeLocal(event.startsAt), location: event.location };
      setFormData(baseline.current);
      setCurrentImageUrl(null);
      setCurrentImageCrop(null);
      setCurrentTileCrop(null);
      setPhoto(null);
      setEventOrg(null);
      setPublishAt('');
      setSavedPublishAt('');
      setLoadingDetails(true);
      revision.current = null;

      // ...и догружаем полную карточку мероприятия (описание, дата окончания, фото и т.д.)
      eventsApi.getById(event.id)
          .then((full) => {
            if (!alive) return;
            revision.current = full.revision ?? null;
            baseline.current = {
              title: full.title,
              description: full.description,
              startsAt: toDatetimeLocal(full.startsAt),
              endsAt: toDatetimeLocal(full.endsAt),
              location: full.location,
              maxParticipants: full.maxParticipants != null ? String(full.maxParticipants) : '',
              category: full.category || '',
              tags: full.tags ?? [],
            };
            setFormData(baseline.current);
            setCurrentImageUrl(full.imageUrl ?? null);
            setCurrentImageCrop(full.imageCrop ?? null);
            setCurrentTileCrop(full.imageTileCrop ?? null);
            setEventOrg(full.organization ?? null);
            const scheduled = toDatetimeLocal(full.scheduledPublishAt);
            setPublishAt(scheduled);
            setSavedPublishAt(scheduled);
          })
          .catch((err) => {
            if (!alive) return;
            console.error('Error loading event details:', err);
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
      setOrganizationId('');
      setPublishAt('');
      setSavedPublishAt('');
    }
    setError(null);
    setDetailsFailed(false);
    setTagsInput('');
    setCategoryInvalid(false);
    return () => { alive = false; };
  }, [isOpen, event, attempt]);

  const handleChange = (
      e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
  ) => {
    const { name, value } = e.target;
    if (name === 'category' && value) setCategoryInvalid(false);
    setFormData(prev => ({
      ...prev,
      [name]: value,
    }));
  };

  const handleCategoryChange = (value: string) => {
    if (value) setCategoryInvalid(false);
    setFormData(prev => ({ ...prev, category: value }));
  };

  /** Теги с учётом набранного, но ещё не добавленного: как на сервере — без ведущего «#», без дублей (регистр не важен), не больше MAX_TAGS. */
  const withTag = (tags: string[], raw: string): string[] => {
    const tag = raw.trim().replace(/^#+/, '').replace(/\s+/g, ' ');
    if (!tag || tags.length >= MAX_TAGS || tags.some(t => t.toLowerCase() === tag.toLowerCase())) return tags;
    return [...tags, tag];
  };

  /** Набранный тег не поместится: предел достигнут, а такого тега ещё нет. */
  const tagOverLimit = (() => {
    const tag = tagsInput.trim().replace(/^#+/, '').replace(/\s+/g, ' ');
    return !!tag && formData.tags.length >= MAX_TAGS && !formData.tags.some(t => t.toLowerCase() === tag.toLowerCase());
  })();

  const handleAddTag = () => {
    if (tagOverLimit) return; // текст остаётся в поле, причина написана под ним
    setFormData(prev => ({ ...prev, tags: withTag(prev.tags, tagsInput) }));
    setTagsInput('');
  };

  const handleRemoveTag = (index: number) => {
    setFormData(prev => ({
      ...prev,
      tags: prev.tags.filter((_, i) => i !== index),
    }));
  };

  // Организацию единственного организатора форма выбирает сама, поэтому выбор организации несохранённым не считаем.
  const handleClose = useCloseGuard(
    () => JSON.stringify(formData) !== JSON.stringify(baseline.current) || !!photo || tagsInput.trim() !== '' || publishAt !== savedPublishAt,
    onClose, loading,
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loadingDetails || detailsFailed) return;
    setError(null);
    setLoading(true);

    try {
      if (!formData.title.trim()) {
        setError('Укажите название мероприятия');
        setLoading(false);
        return;
      }
      if (!formData.description.trim()) {
        setError('Укажите описание мероприятия');
        setLoading(false);
        return;
      }
      if (!formData.startsAt) {
        setError('Укажите дату начала');
        setLoading(false);
        return;
      }
      if (!formData.endsAt) {
        setError('Укажите дату окончания');
        setLoading(false);
        return;
      }
      // Поля показывают время Тирасполя (toDatetimeLocal), поэтому и читаем их по Тирасполю, а не по поясу браузера.
      const startsAtIso = fromDatetimeLocal(formData.startsAt);
      const endsAtIso = fromDatetimeLocal(formData.endsAt);
      if (!startsAtIso || !endsAtIso) {
        setError('Укажите корректные даты начала и окончания');
        setLoading(false);
        return;
      }
      if (new Date(endsAtIso) <= new Date(startsAtIso)) {
        setError('Дата окончания должна быть позже даты начала');
        setLoading(false);
        return;
      }
      if (!formData.location.trim()) {
        setError('Укажите место проведения');
        setLoading(false);
        return;
      }

      if (!formData.category) {
        setCategoryInvalid(true);
        setError('Выберите категорию мероприятия — это обязательное поле');
        setLoading(false);
        return;
      }
      const publishAtIso = canSchedule ? fromDatetimeLocal(publishAt) : null;
      if (canSchedule && publishAt && !publishAtIso) {
        setError('Укажите корректное время публикации');
        setLoading(false);
        return;
      }
      if (publishAtIso && publishAt !== savedPublishAt) {
        if (new Date(publishAtIso) <= new Date()) {
          setError('Время публикации должно быть в будущем');
          setLoading(false);
          return;
        }
        if (new Date(publishAtIso) >= new Date(endsAtIso)) {
          setError('Публикация должна быть запланирована раньше окончания мероприятия');
          setLoading(false);
          return;
        }
      }

      if (!event && !isAdmin && orgs.length === 0) {
        setError('Вы не состоите ни в одной организации в роли организатора. Обратитесь к администратору.');
        setLoading(false);
        return;
      }
      if (!event && !isAdmin && !organizationId) {
        setError('Выберите организацию, от имени которой проводится мероприятие');
        setLoading(false);
        return;
      }

      // «1e3» — допустимая запись числа для поля number: Number читает её как 1000, а parseInt прочитал бы как 1.
      const maxParticipants = formData.maxParticipants ? Number(formData.maxParticipants) : null;
      if (maxParticipants !== null && (!Number.isInteger(maxParticipants) || maxParticipants < 1)) {
        setError('Макс. участников: укажите целое число не меньше 1');
        setLoading(false);
        return;
      }
      if (tagOverLimit) {
        setError(`Тег «${tagsInput.trim()}» не добавлен: у мероприятия может быть не больше ${MAX_TAGS} тегов. Удалите лишний тег или очистите поле.`);
        setLoading(false);
        return;
      }

      const payload = {
        title: formData.title,
        description: formData.description,
        startsAt: startsAtIso,
        endsAt: endsAtIso,
        location: formData.location,
        ...(maxParticipants !== null && { maxParticipants }),
        category: formData.category,
        // Всегда отправляем список: пустой при редактировании очищает теги.
        // Тег, который набран, но не добавлен Enter'ом, не теряется при сохранении.
        tags: withTag(formData.tags, tagsInput),
      };

      if (event) {
        const saved = await adminApi.updateEvent(event.id, { ...payload, ...(revision.current && { revision: revision.current }) });
        // Если дальше не сохранится фото или расписание, повторное «Сохранить» не должно спорить с нашей же правкой.
        revision.current = (saved as { revision?: string } | undefined)?.revision ?? revision.current;
        // Расписание публикации черновика: меняем только если оно изменилось.
        if (canSchedule && publishAt !== savedPublishAt) {
          if (publishAtIso) await adminApi.scheduleEvent(event.id, publishAtIso);
          else await adminApi.unscheduleEvent(event.id);
        }
        // Фото: новый файл, только кадр или удаление — тем, что нужно, без повторной отправки неизменённого.
        await savePhotoChanges(photo, !!currentImageUrl, {
          upload: (file, crop) => adminApi.uploadEventImage(event.id, file, crop),
          remove: () => adminApi.deleteEventImage(event.id),
          setCrop: crop => adminApi.setEventImageCrop(event.id, crop),
          resetCrop: () => adminApi.resetEventImageCrop(event.id),
          setTileCrop: crop => adminApi.setEventImageTileCrop(event.id, crop),
          resetTileCrop: () => adminApi.resetEventImageTileCrop(event.id),
        });
        notify('Мероприятие обновлено');
      } else {
        // Новое мероприятие: фото загружается заранее и привязывается при создании — идентификатор для этого не нужен.
        const staged = await stagePhoto(photo);
        await adminApi.createEvent({
          ...payload,
          ...(organizationId && { organizationId }),
          ...(staged && { imageId: staged.imageId, imageCrop: staged.crop, ...(staged.tileCrop && { imageTileCrop: staged.tileCrop }) }),
          ...(publishAtIso && { publishAt: publishAtIso }),
        });
        notify(publishAtIso ? 'Мероприятие создано и будет опубликовано в назначенное время' : 'Мероприятие создано');
      }

      onSuccess();
      onClose();
    } catch (err: any) {
      console.error('Error:', err);
      setError(adminErrorMessage(err, 'Не удалось сохранить мероприятие. Проверьте данные и попробуйте ещё раз.'));
    } finally {
      setLoading(false);
    }
  };

  return (
      <Modal
          isOpen={isOpen}
          onClose={handleClose}
          title={event ? 'Редактировать мероприятие' : 'Создать новое мероприятие'}
          maxWidth="max-w-2xl"
      >
        {detailsFailed && (
            <ErrorState message="Не удалось загрузить полные данные мероприятия." onRetry={() => setAttempt(a => a + 1)} />
        )}
        <form onSubmit={handleSubmit} className={detailsFailed ? 'hidden' : 'space-y-4'}>
          <div>
            <label className="block text-[13px] font-medium text-ink-700 mb-1.5">
              Название <span className="text-danger-700">*</span>
            </label>
            <input
                type="text"
                name="title"
                value={formData.title}
                onChange={handleChange}
                placeholder="Название мероприятия"
                className="w-full px-3 py-2 text-sm"
                required
            />
          </div>

          {!event && (
            <div>
              <label className="block text-[13px] font-medium text-ink-700 mb-1.5">
                Организация {!isAdmin && <span className="text-danger-700">*</span>}
              </label>
              <select value={organizationId} onChange={(e) => setOrganizationId(e.target.value)} className="w-full px-3 py-2 text-sm">
                <option value="">{isAdmin ? 'От платформы (без организации)' : 'Выберите организацию'}</option>
                {orgs.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
              {!isAdmin && orgsFailed && (
                <p className="text-xs text-danger-700 mt-1">Не удалось загрузить организации. Закройте окно и откройте его снова.</p>
              )}
              {!isAdmin && !orgsFailed && orgs.length === 0 && (
                <p className="text-xs text-warning-700 mt-1">Вы не состоите ни в одной организации как организатор — обратитесь к администратору.</p>
              )}
            </div>
          )}
          {event && eventOrg && (
            <p className="text-[13px] text-ink-400">Организация: <span className="text-ink-700">{eventOrg.name}</span></p>
          )}

          <PhotoField
              purpose="event"
              label="Фото мероприятия"
              selection={photo}
              onChange={(value) => { setPhoto(value); }}
              existingUrl={currentImageUrl}
              existingCrop={currentImageCrop}
              existingTileCrop={currentTileCrop}
              disabled={loadingDetails || (!!event && (event.status === 'Cancelled' || event.status === 'Completed'))}
              removable={canRemovePhoto}
              hint={event?.status === 'Published' && currentImageUrl
                ? 'У опубликованного мероприятия фото можно заменить, но не убрать'
                : 'Фото можно выбрать сразу — сохранять мероприятие для этого не нужно'}
          />

          <div>
            <label className="block text-[13px] font-medium text-ink-700 mb-1.5">
              Описание <span className="text-danger-700">*</span>
            </label>
            <textarea
                name="description"
                value={formData.description}
                onChange={handleChange}
                placeholder="Подробное описание мероприятия"
                rows={4}
                className="w-full bg-surface-2 border border-line-strong rounded-lg px-3 py-2 text-ink-900 placeholder-ink-400 focus:outline-none focus:border-brand-500 resize-none"
                required
            />
          </div>

          <div>
            <label className="block text-[13px] font-medium text-ink-700 mb-1.5">
              Место <span className="text-danger-700">*</span>
            </label>
            <input
                type="text"
                name="location"
                value={formData.location}
                onChange={handleChange}
                placeholder="Адрес или описание места"
                className="w-full px-3 py-2 text-sm"
                required
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-[13px] font-medium text-ink-700 mb-1.5">
                Начало <span className="text-danger-700">*</span>
              </label>
              <input
                  type="datetime-local"
                  name="startsAt"
                  value={formData.startsAt}
                  onChange={handleChange}
                  className="w-full px-3 py-2 text-sm"
                  required
              />
            </div>

            <div>
              <label className="block text-[13px] font-medium text-ink-700 mb-1.5">
                Окончание <span className="text-danger-700">*</span>
              </label>
              <input
                  type="datetime-local"
                  name="endsAt"
                  value={formData.endsAt}
                  onChange={handleChange}
                  className="w-full px-3 py-2 text-sm"
                  required
              />
            </div>
          </div>
          {event && (
            <p className="text-xs text-ink-400">
              Окончание должно быть позже начала{event.status === 'Published' && ' и позже текущего времени'}.
              {' '}Сроки задач мероприятия: не раньше чем за 30 дней до начала и не позже чем через 7 дней после окончания.
              Если задача не подходит к новым датам, изменения не сохранятся: сначала перенесите или отмените её
              в разделе «Задачи и команды».
            </p>
          )}

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-[13px] font-medium text-ink-700 mb-1.5">
                Макс. участников
              </label>
              <input
                  type="number"
                  name="maxParticipants"
                  value={formData.maxParticipants}
                  onChange={handleChange}
                  placeholder="Не ограничено"
                  min="1"
                  className="w-full px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="event-category" className="block text-[13px] font-medium text-ink-700 mb-1.5">
                Категория <span className="text-danger-700">*</span>
              </label>
              <CategoryPicker
                  id="event-category"
                  value={formData.category}
                  options={categoryOptions}
                  onChange={handleCategoryChange}
                  canManage={isAdmin}
                  invalid={categoryInvalid}
                  describedBy={categoryInvalid ? 'event-category-error' : undefined}
              />
              {categoryInvalid && <p id="event-category-error" className="text-xs text-danger-700 mt-1">Выберите категорию из списка</p>}
            </div>
          </div>

          <div>
            <label className="block text-[13px] font-medium text-ink-700 mb-1.5">Теги</label>
            <div className="flex gap-2 mb-2">
              <input
                  type="text"
                  value={tagsInput}
                  maxLength={MAX_TAG_LENGTH}
                  onChange={(e) => setTagsInput(e.target.value)}
                  onKeyDown={(e) => {
                    // Enter (и запятая) добавляют тег; пока идёт ввод через IME, Enter подтверждает слово, а не тег.
                    if (e.nativeEvent.isComposing) return;
                    if (e.key === 'Enter' || e.key === ',') {
                      e.preventDefault();
                      handleAddTag();
                    }
                  }}
                  placeholder="Введите тег и нажмите Enter"
                  aria-label="Новый тег"
                  className="flex-1 bg-surface-2 border border-line-strong rounded-lg px-3 py-2 text-ink-900 placeholder-ink-400 focus:outline-none focus:border-brand-500"
              />
              <button
                  type="button"
                  onClick={handleAddTag}
                  className="btn btn-primary"
              >
                +
              </button>
            </div>
            {tagOverLimit && (
              <p role="status" className="text-xs text-danger-700 mb-2">Можно добавить не больше {MAX_TAGS} тегов. Чтобы добавить этот, удалите один из прежних.</p>
            )}
            {formData.tags.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {formData.tags.map((tag, idx) => (
                      <div
                          key={idx}
                          className="flex items-center gap-2 bg-brand-100 text-brand-700 px-2 py-1 rounded-full text-sm"
                      >
                        <span>{tag}</span>
                        <button
                            type="button"
                            onClick={() => handleRemoveTag(idx)}
                            className="hover:text-danger-700 transition"
                        >
                          ✕
                        </button>
                      </div>
                  ))}
                </div>
            )}
          </div>

          {canSchedule && (
            <SchedulePublicationField value={publishAt} onChange={setPublishAt} subject="Мероприятие" disabled={loading || loadingDetails} />
          )}

          <FormError>{error}</FormError>

          <div className="flex gap-2 pt-4">
            <button
                type="submit"
                disabled={loading || loadingDetails || detailsFailed}
                className="btn btn-primary flex-1"
            >
              {loading && <Spinner />}
              {event ? 'Сохранить изменения' : 'Создать мероприятие'}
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