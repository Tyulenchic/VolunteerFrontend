import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useNotification } from '../../context/NotificationContext';
import { useApiError } from '../../hooks/useApiError';
import { usersApi } from '../../api/users';
import { authApi } from '../../api/auth';
import { eventsApi } from '../../api/events';
import { publicUsersApi } from '../../api/publicUsers';
import { Spinner } from '../../components/Spinner';
import { Button } from '../../components/ui/Button';
import { PublicError } from '../../components/PublicStates';
import { useAuthBlobUrl } from '../../components/SecureImage';
import { DossierExportButtons } from '../../components/DossierExportButtons';
import { AvatarPanel, type AvatarPanelHandle } from '../../components/profile/AvatarPanel';
import { BookletCard } from '../../components/profile/BookletCard';
import { BookletScansPanel } from '../../components/profile/BookletScans';
import { SessionsPanel } from '../../components/profile/SessionsPanel';
import { MyOrganizationsPanel } from '../../components/profile/MyOrganizationsPanel';
import { ProfileView, type ProfileTab } from '../../components/profile/ProfileView';
import { ShareProfileButton } from '../../components/profile/ShareProfileButton';
import { ProfileMenu } from '../../components/profile/ProfileMenu';
import { CoverEditButton } from '../../components/profile/CoverEditButton';
import { PhotoEditorModal } from '../../components/PhotoField';
import { actionErrorText, loadErrorText } from '../../utils/apiError';
import { checkPhone, phoneError, PHONE_HINT, PHONE_PLACEHOLDER } from '../../utils/phone';
import { CancelParticipationDialog } from '../../components/CancelParticipationDialog';
import type { ProfileEventDto, PublicUserDto } from '../../types/user';
import type { ParticipationResponseDto } from '../../types/event';
import type { ProfileField } from '../../types/user';
import type { ImageCropDto } from '../../types/organization';

const VISIBILITY_OPTIONS: Array<{ key: ProfileField; label: string }> = [
  { key: 'FullName',    label: 'ФИО' },
  { key: 'Photo',       label: 'Фотография' },
  { key: 'City',        label: 'Город проживания' },
  { key: 'BookNumber',  label: 'Номер книжки' },
  { key: 'About',       label: 'О себе' },
  { key: 'SocialLinks', label: 'Социальные сети' },
  { key: 'Events',      label: 'Мероприятия, в которых я участвовал' },
  { key: 'Organizations', label: 'Организации, в которых я состою' },
];

const STATUS_LABEL: Record<string, string> = {
  Pending:'На рассмотрении', Approved:'Одобрено',
  Rejected:'Отклонено', AttendanceConfirmed:'Посещение подтверждено', Withdrawn:'Отозвана',
};
const STATUS_COLOR: Record<string, string> = {
  Pending:'bg-amber-50 text-amber-800', Approved:'bg-vol-green-soft text-vol-green',
  Rejected:'bg-red-50 text-vol-warn', AttendanceConfirmed:'bg-vol-accent-soft text-primary-dark', Withdrawn:'bg-vol-bg text-vol-muted',
};
/** Бейдж статуса и роли: одна форма на всю страницу, обычный регистр. */
const BADGE = 'inline-flex items-center rounded-full px-2.5 py-0.5 text-meta font-semibold whitespace-nowrap';

/** profile — сама страница (обложка, лента, вкладки); остальное — отдельные экраны из кнопок шапки. */
type Mode = 'profile' | 'public' | 'settings' | 'security' | 'danger';

const MODE_TITLE: Record<Exclude<Mode, 'profile'>, string> = {
  settings: 'Редактирование профиля',
  public: 'Как видят ваш профиль другие',
  security: 'Безопасность и вход',
  danger: 'Удаление аккаунта',
};

export function ProfilePage() {
  const { user, logout, refreshUser } = useAuth();
  const { notify } = useNotification();
  const navigate = useNavigate();
  const { error: apiErr, capture, setError } = useApiError();
  const [tab, setTab] = useState<Mode>('profile');
  const [publicView, setPublicView] = useState<PublicUserDto | null>(null);
  const [publicFailed, setPublicFailed] = useState<string | null>(null);
  const [publicAttempt, setPublicAttempt] = useState(0);
  // Пока аватар на проверке, публичного адреса нет — владельцу показываем его по адресу с токеном.
  const ownAvatar = useAuthBlobUrl(user && !user.avatarUrl ? user.avatarPreviewUrl : null, user?.updatedAt);

  const [firstName, setFirstName] = useState(user?.firstName ?? '');
  const [lastName,  setLastName]  = useState(user?.lastName  ?? '');
  const [bio,       setBio]       = useState(user?.bio       ?? '');
  const [middleName, setMiddleName] = useState(user?.middleName ?? '');
  const [birthYear,  setBirthYear]  = useState(user?.birthYear ? String(user.birthYear) : '');
  const [city,       setCity]       = useState(user?.city ?? '');
  const [bookNumber, setBookNumber] = useState(user?.bookNumber ?? '');
  const [phone,      setPhone]      = useState(user?.phoneNumber ?? '');
  const [phoneErr,   setPhoneErr]   = useState('');
  const [cities,     setCities]     = useState<string[]>([]);
  const [socialText, setSocialText] = useState((user?.socialLinks ?? []).join('\n'));
  const [publicFields, setPublicFields] = useState<ProfileField[]>(user?.publicFields ?? []);
  const [isClosed,  setIsClosed]  = useState(user?.isProfileClosed ?? false);
  const [saving,    setSaving]    = useState(false);
  // Аватар сохраняется той же кнопкой «Сохранить», что и личные данные (она стоит под блоком аватара).
  const avatarRef = useRef<AvatarPanelHandle>(null);
  const [avatarDirty, setAvatarDirty] = useState(false);
  const onAvatarDirty = useCallback((d: boolean) => setAvatarDirty(d), []);

  const [curPw,     setCurPw]   = useState('');
  const [newPw,     setNewPw]   = useState('');
  const [confPw,    setConfPw]  = useState('');
  const [pwLoading, setPwLoading] = useState(false);
  const [pwErr,     setPwErr]   = useState('');

  const [activities, setActivities] = useState<ParticipationResponseDto[]>([]);
  const [actLoading, setActLoading] = useState(true);
  const [actFailed, setActFailed] = useState(false);

  // Обложка: выбранный файл показывается сразу; пока обложка на проверке, публичного адреса нет — владельцу она
  // приходит по адресу с токеном (как аватар), остальные видят стандартную обложку сайта.
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [coverBusy, setCoverBusy] = useState(false);
  // Открытый редактор обложки: pick — новый файл и область, crop — только область у загруженной обложки.
  const [coverEditor, setCoverEditor] = useState<'pick' | 'crop' | null>(null);
  // Выбранная область показывается сразу, не дожидаясь ответа сервера и обновления профиля.
  const [coverCropNow, setCoverCropNow] = useState<ImageCropDto | null>(null);
  useEffect(() => () => { if (coverPreview) URL.revokeObjectURL(coverPreview); }, [coverPreview]);
  const ownCover = useAuthBlobUrl(user && user.coverStatus === 'Pending' ? user.coverPreviewUrl ?? null : null, user?.coverStatus);

  const [deleteInput, setDeleteInput] = useState('');
  const [deleting,    setDeleting]    = useState(false);
  const [revoking,    setRevoking]    = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const CONFIRM_WORD = 'УДАЛИТЬ';

  const [withdrawingId, setWithdrawingId] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<ParticipationResponseDto | null>(null);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const openCancel = (a: ParticipationResponseDto) => { setCancelError(null); setCancelling(a); };
  const handleCancel = async (reason: string) => {
    if (!cancelling) return;
    setCancelError(null);
    setWithdrawingId(cancelling.id);
    try {
      await eventsApi.cancelParticipation(cancelling.id, reason);
      // Запись остаётся в списке со статусом «Отозвана» и вашим комментарием.
      setActivities(prev => prev.map(a => a.id === cancelling.id ? { ...a, status: 'Withdrawn', withdrawalReason: reason || null } : a));
      notify(cancelling.status === 'Approved' ? 'Вы отказались от участия. Организатор получит уведомление.' : 'Заявка отозвана', 'info');
      setCancelling(null);
    } catch (err) {
      setCancelError(actionErrorText(cancelling.status === 'Approved' ? 'Не удалось отказаться от участия.' : 'Не удалось отозвать заявку.', err));
    } finally {
      setWithdrawingId(null);
    }
  };

  // Значения формы = сохранённый профиль. Тот же сброс — у кнопки «Отменить изменения».
  const resetForm = () => {
    if (!user) return;
    setFirstName(user.firstName ?? '');
    setLastName(user.lastName  ?? '');
    setBio(user.bio ?? '');
    setMiddleName(user.middleName ?? '');
    setBirthYear(user.birthYear ? String(user.birthYear) : '');
    setCity(user.city ?? '');
    setBookNumber(user.bookNumber ?? '');
    setPhone(user.phoneNumber ?? '');
    setPhoneErr('');
    setSocialText((user.socialLinks ?? []).join('\n'));
    setPublicFields(user.publicFields ?? []);
    setIsClosed(user.isProfileClosed ?? false);
  };
  // eslint-disable-next-line react-hooks/set-state-in-effect -- форма синхронизируется с профилем после загрузки/сохранения
  useEffect(resetForm, [user]);

  useEffect(() => {
    publicUsersApi.getCities().then(setCities).catch(() => setCities([]));
  }, []);

  // Заявки нужны сразу: из подтверждённых строится лента «Мои мероприятия», остальные — вкладка «Мои заявки».
  const loadActivities = () => {
    eventsApi.getMyParticipations()
      .then(list => { setActivities(list); setActFailed(false); })
      .catch(() => { setActFailed(true); notify('Не удалось загрузить мероприятия', 'error'); })
      .finally(() => setActLoading(false));
  };
  useEffect(loadActivities, []);
  const retryActivities = () => { setActLoading(true); loadActivities(); };

  // «Как видят другие»: профиль так, как его отдаёт сервер посторонним (с учётом скрытых полей).
  useEffect(() => {
    if (tab === 'public' && user) publicUsersApi.getById(user.id)
      .then(view => { setPublicView(view); setPublicFailed(null); })
      .catch(e => { setPublicView(null); setPublicFailed(loadErrorText('Не удалось загрузить публичный вид.', e)); });
  }, [tab, user?.id, user?.publicFields, publicAttempt]);
  const retryPublic = () => { setPublicFailed(null); setPublicAttempt(a => a + 1); };

  // Новый экран — с начала страницы, иначе «Редактировать» открывается где-то внизу.
  useEffect(() => { window.scrollTo({ top: 0, behavior: 'smooth' }); }, [tab]);

  const attended = useMemo<ProfileEventDto[]>(() => activities
    .filter(a => a.status === 'AttendanceConfirmed')
    .map(a => ({ eventId: a.eventId, title: a.eventTitle, startsAt: '' })), [activities]);

  if (!user) return null;

  const sameSet = (a: ProfileField[], b: ProfileField[]) => a.length === b.length && a.every(x => b.includes(x));
  const dirty =
    firstName !== (user.firstName ?? '') || lastName !== (user.lastName ?? '') || middleName !== (user.middleName ?? '') ||
    bio !== (user.bio ?? '') || birthYear !== (user.birthYear ? String(user.birthYear) : '') || city !== (user.city ?? '') ||
    bookNumber !== (user.bookNumber ?? '') || phone !== (user.phoneNumber ?? '') ||
    socialText !== (user.socialLinks ?? []).join('\n') || !sameSet(publicFields, user.publicFields ?? []) ||
    isClosed !== (user.isProfileClosed ?? false);

  const displayName = [user.lastName, user.firstName].filter(Boolean).join(' ') || user.email.split('@')[0];

  /** Свой профиль в той же форме, что и публичный, но со всеми своими данными (владелец видит всё). */
  const ownView: PublicUserDto = {
    id: user.id, role: user.role, createdAt: user.createdAt,
    firstName: user.firstName || (user.lastName ? null : displayName), lastName: user.lastName, middleName: user.middleName,
    birthYear: user.birthYear, city: user.city, bookNumber: user.bookNumber, bio: user.bio, socialLinks: user.socialLinks ?? [],
    avatarUrl: user.avatarUrl, avatarThumbnailUrl: user.avatarThumbnailUrl, avatarCrop: user.avatarCrop,
    phoneNumber: user.phoneNumber, events: attended,
    organizations: (user.organizations ?? []).map(m => m.organization),
    isClosed: false, coverUrl: user.coverUrl ?? null, coverCrop: coverCropNow ?? user.coverCrop ?? null,
  };

  /** Новый файл с выбранной областью: уходит на проверку модератору, как и раньше. */
  const uploadCover = async (file: File, crop: ImageCropDto) => {
    setCoverPreview(URL.createObjectURL(file));
    setCoverCropNow(crop);
    setCoverBusy(true);
    try {
      const saved = await usersApi.uploadCover(file, crop);
      await refreshUser();
      if (saved.coverStatus === 'Pending') {
        // Выбранный файл остаётся на экране: это и есть то, что ушло на проверку.
        notify('Обложка сохранена и отправлена на проверку: другие увидят её после одобрения модератором', 'info');
      } else {
        setCoverPreview(null);
        notify('Обложка обновлена');
      }
    } catch (err) {
      setCoverPreview(null);
      capture(err);
    } finally {
      setCoverCropNow(null);
      setCoverBusy(false);
    }
  };

  /** Только область у уже загруженной обложки: повторной проверки не нужно. */
  const changeCoverCrop = async (crop: ImageCropDto) => {
    setCoverCropNow(crop);
    setCoverBusy(true);
    try {
      await usersApi.setCoverCrop(crop);
      await refreshUser();
      notify('Область обложки сохранена');
    } catch (err) { capture(err); }
    finally { setCoverCropNow(null); setCoverBusy(false); }
  };

  const removeCover = async () => {
    setCoverBusy(true);
    try {
      await usersApi.deleteCover();
      setCoverPreview(null);
      setCoverCropNow(null);
      await refreshUser();
      notify('Обложка убрана', 'info');
    } catch (err) { capture(err); }
    finally { setCoverBusy(false); }
  };

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dirty) {
      // Изменено только фото: личные данные не трогаем.
      if (avatarDirty) { setSaving(true); try { await avatarRef.current?.save(); } finally { setSaving(false); } }
      return;
    }
    const phoneCheck = checkPhone(phone);
    if (!phoneCheck.ok) { setPhoneErr(phoneCheck.error); document.getElementById('profile-phone')?.focus(); return; }
    setPhoneErr('');
    setSaving(true); setError(undefined);
    try {
      await usersApi.updateProfile({
        firstName:  firstName  || undefined,
        lastName:   lastName   || undefined,
        middleName: middleName || undefined,
        bio:        bio        || undefined,
        birthYear:  birthYear ? Number(birthYear) : undefined,
        city:       city       || undefined,
        bookNumber: bookNumber || undefined,
        phoneNumber: phoneCheck.value || undefined,
        socialLinks: socialText.split('\n').map(l => l.trim()).filter(Boolean),
        publicFields,
        isProfileClosed: user.role !== 'Volunteer' ? isClosed : false,
      });
      await refreshUser();
      notify('Профиль обновлён!');
      if (avatarDirty) await avatarRef.current?.save();
    } catch(err) { capture(err); }
    finally { setSaving(false); }
  };

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault(); setPwErr(''); setError(undefined);
    if (newPw.length < 8)  { setPwErr('Новый пароль: минимум 8 символов'); return; }
    if (newPw !== confPw)  { setPwErr('Пароли не совпадают'); return; }
    setPwLoading(true);
    try {
      await usersApi.changePassword({ currentPassword: curPw, newPassword: newPw });
      notify('Пароль изменён!');
      setCurPw(''); setNewPw(''); setConfPw('');
    } catch(err) { capture(err); }
    finally { setPwLoading(false); }
  };

  const revokeAll = async () => {
    setRevoking(true);
    try {
      await authApi.revokeAll();
      notify('Вы вышли на всех устройствах', 'info');
      navigate('/login');
    } catch(err) { capture(err); setRevoking(false); }
  };

  const deleteAccount = async () => {
    if (deleteInput !== CONFIRM_WORD) { notify('Введите слово подтверждения', 'error'); return; }
    setDeleting(true);
    try {
      await usersApi.deleteAccount();
      await logout();
      notify('Аккаунт удалён', 'info');
      navigate('/');
    } catch(err) { capture(err); setDeleting(false); }
  };

  const inp = 'w-full h-11 px-3.5 text-body-sm bg-vol-surface border border-vol-ctrl rounded-control focus:ring-2 focus:ring-primary/40 focus:border-primary outline-none transition';
  const area = 'w-full px-3.5 py-2.5 text-body-sm bg-vol-surface border border-vol-ctrl rounded-control focus:ring-2 focus:ring-primary/40 focus:border-primary outline-none transition resize-none';
  const lbl = 'block text-ctrl font-medium text-vol-fg mb-1.5';

  /* ── Вкладка «Мои заявки» (только владельцу): все заявки, кроме уже попавших в ленту ── */
  const applications = (
    <div>
      <h2 className="mb-5 font-display text-[1.375rem] font-bold text-vol-head sm:text-[1.625rem]">Мои заявки на мероприятия</h2>
      {actLoading
        ? <div className="flex justify-center py-10"><Spinner /></div>
        : actFailed
          ? <div className="rounded-2xl border border-vol-line bg-vol-surface px-4"><PublicError message="Не удалось загрузить ваши заявки." onRetry={retryActivities} /></div>
        : activities.length === 0
          ? <div className="rounded-2xl border border-vol-line bg-vol-surface py-10 text-center">
              <i className="fas fa-calendar-times mb-3 block text-4xl text-vol-rule" aria-hidden />
              <p className="vol-text-sm mb-5">Вы ещё не подавали заявок на мероприятия</p>
              <Button to="/events" size="lg">Найти мероприятие</Button>
            </div>
          : <div className="space-y-3">
              {activities.map(a => (
                <div key={a.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-2xl border border-vol-line bg-vol-surface p-3 sm:p-4">
                  <div className="min-w-0">
                    <p className="text-body-sm font-semibold text-vol-fg">{a.eventTitle}</p>
                    <p className="vol-meta">Заявка от {new Date(a.createdAt).toLocaleDateString('ru-RU')}</p>
                    {a.status === 'Withdrawn' && a.withdrawalReason && (
                      <p className="vol-text-sm mt-1"><i className="fas fa-comment-dots mr-1 text-primary" />Ваш комментарий: {a.withdrawalReason}</p>
                    )}
                    {a.adminComment && (
                      <p className="vol-text-sm mt-1"><i className="fas fa-comment mr-1 text-primary" />{a.adminComment}</p>
                    )}
                  </div>
                  <div className="flex flex-shrink-0 items-center gap-2">
                    {a.status === 'Pending' && (
                      <button onClick={() => openCancel(a)} disabled={withdrawingId === a.id}
                        className="press-flat h-8 rounded-control border border-red-200 bg-vol-surface px-3 text-meta font-semibold text-vol-warn hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50">
                        {withdrawingId === a.id ? <i className="fas fa-spinner fa-spin" /> : 'Отозвать'}
                      </button>
                    )}
                    {a.status === 'Approved' && (
                      <button onClick={() => openCancel(a)} disabled={withdrawingId === a.id}
                        className="press-flat h-8 rounded-control border border-red-200 bg-vol-surface px-3 text-meta font-semibold text-vol-warn hover:bg-red-50 disabled:opacity-50">
                        Не смогу прийти
                      </button>
                    )}
                    <span className={`${BADGE} ${STATUS_COLOR[a.status] ?? 'bg-vol-bg text-vol-muted'}`}>{STATUS_LABEL[a.status] ?? a.status}</span>
                  </div>
                </div>
              ))}
            </div>}
    </div>
  );

  const extraTabs: ProfileTab[] = [{ key: 'applications', label: 'Мои заявки', icon: 'send', content: applications }];

  /* ── Дополнение вкладки «Информация»: статус аккаунта и книжка добровольца ── */
  const infoExtra = (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {[
          { icon:'fa-calendar-alt', label:'Участник с', val: new Date(user.createdAt).toLocaleDateString('ru-RU') },
          { icon:'fa-envelope',     label:'Email',      val: user.emailConfirmed ? 'Подтверждён' : 'Не подтверждён' },
          { icon:'fa-at',           label:'Почта',      val: user.email },
          { icon:'fa-shield-alt',   label:'Статус',     val: user.isActive ? 'Активен' : 'Заблокирован' },
        ].map(s => (
          <div key={s.label} className="min-w-0 rounded-2xl border border-vol-line bg-vol-surface p-3 sm:p-4">
            <div className="mb-1 flex items-center gap-2 text-meta text-vol-faint"><i className={`fas ${s.icon} text-primary`} aria-hidden />{s.label}</div>
            <p className="truncate text-ctrl font-semibold text-vol-fg">{s.val}</p>
          </div>
        ))}
      </div>
      <BookletCard />
      <div className="flex flex-wrap gap-2">
        <Link to="/my-tasks" className="btn btn-secondary no-underline"><i className="fas fa-list-check" aria-hidden /> Мои задачи и часы</Link>
        <Link to="/help" className="btn btn-secondary no-underline"><i className="fas fa-hand-holding-heart" aria-hidden /> Мои заявки на помощь</Link>
      </div>
      {user.updatedAt && <p className="vol-meta">Последнее обновление: {new Date(user.updatedAt).toLocaleString('ru-RU')}</p>}
    </div>
  );

  const headerActions = (
    <>
      <ShareProfileButton userId={user.id} name={displayName} />
      <button type="button" className="vol-profile-btn max-sm:!w-11 max-sm:!px-0" onClick={() => setTab('settings')} aria-label="Редактировать профиль">
        <i className="fas fa-pen" aria-hidden /><span className="max-sm:hidden">Редактировать</span>
      </button>
      <ProfileMenu items={[
        { key: 'public',   label: 'Как видят другие',     icon: 'fa-eye',        onSelect: () => setTab('public') },
        { key: 'settings', label: 'Видимость профиля',    icon: 'fa-user-shield', onSelect: () => { setTab('settings'); window.setTimeout(() => document.getElementById('pf-visibility')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 350); } },
        { key: 'security', label: 'Пароль и сеансы',      icon: 'fa-lock',       onSelect: () => setTab('security') },
        { key: 'danger',   label: 'Удалить аккаунт',      icon: 'fa-trash-alt',  onSelect: () => setTab('danger'), danger: true },
      ]} />
    </>
  );

  return (
    <div>
      <div className="wrap py-5 sm:py-8">

        {tab === 'profile' && (
          <>
            {!user.emailConfirmed && (
              <div className="mb-4 flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-ctrl font-medium text-amber-800">
                <i className="fas fa-exclamation-circle" aria-hidden />Email не подтверждён — подтвердите почту, чтобы подавать заявки.
              </div>
            )}
            <ProfileView
              user={ownView}
              isOwner
              avatarSrcOverride={ownAvatar}
              coverPreview={coverPreview ?? ownCover}
              coverAction={<CoverEditButton hasCustom={!!(coverPreview || user.coverUrl || user.coverStatus)} busy={coverBusy} onPick={() => setCoverEditor('pick')} onCrop={() => setCoverEditor('crop')} onRemove={removeCover} />}
              avatarAction={
                <button type="button" className="vol-photo-btn is-round" aria-label="Изменить фото профиля" title="Изменить фото профиля"
                  onClick={() => { setTab('settings'); window.setTimeout(() => document.getElementById('profile-avatar-panel')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 350); }}>
                  <i className="fas fa-pen" aria-hidden />
                </button>
              }
              badges={<>
                {!user.isActive && <span className={`${BADGE} bg-red-50 text-vol-warn`}>Заблокирован</span>}
                {/* Видно только владельцу: почему другие пока не видят новое фото или обложку. */}
                {user.avatarStatus === 'Pending' && <span className={`${BADGE} bg-amber-50 text-amber-800`} title="Другие увидят фото после одобрения модератором"><i className="fas fa-hourglass-half mr-1.5" aria-hidden />Фото на проверке</span>}
                {user.coverStatus === 'Pending' && <span className={`${BADGE} bg-amber-50 text-amber-800`} title="Другие увидят обложку после одобрения модератором"><i className="fas fa-hourglass-half mr-1.5" aria-hidden />Обложка на проверке</span>}
              </>}
              actions={headerActions}
              eventsPending={actLoading}
              onEventsRetry={actFailed ? retryActivities : undefined}
              organizationsContent={<MyOrganizationsPanel />}
              extraTabs={extraTabs}
              infoExtra={infoExtra}
            />
          </>
        )}

        {tab !== 'profile' && (
          <>
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <button type="button" onClick={() => setTab('profile')} className="mb-2 inline-flex items-center gap-2 text-ctrl font-medium text-vol-muted hover:text-primary">
                  <i className="fas fa-arrow-left" aria-hidden />Вернуться в профиль
                </button>
                <h1 className="font-display text-[1.625rem] font-bold text-vol-head sm:text-[2rem]">{MODE_TITLE[tab]}</h1>
              </div>
              {tab !== 'public' && (
                <div role="tablist" aria-label="Разделы настроек" className="flex rounded-xl border border-vol-line bg-vol-surface p-1">
                  {([['settings', 'Профиль', 'fa-pen'], ['security', 'Безопасность', 'fa-lock'], ['danger', 'Удаление', 'fa-trash-alt']] as const).map(([k, l, i]) => (
                    <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
                      className={`inline-flex h-9 items-center gap-2 rounded-lg px-3 text-ctrl font-medium transition ${
                        tab === k ? (k === 'danger' ? 'bg-red-50 text-vol-warn' : 'bg-vol-accent-soft text-primary') : 'text-vol-muted hover:text-vol-fg'}`}>
                      <i className={`fas ${i}`} aria-hidden /><span className="max-sm:sr-only">{l}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {tab === 'public' && (publicView
              ? <ProfileView user={publicView} headingLevel={2} isOwner={false}
                  badges={<span className="rounded-full bg-amber-50 px-3 py-1 text-meta font-semibold text-amber-800"><i className="fas fa-eye mr-1.5" aria-hidden />Так видят вас другие</span>} />
              : publicFailed ? <PublicError message={publicFailed} onRetry={retryPublic} />
              : <div className="flex justify-center py-10"><Spinner /></div>)}

            {tab !== 'public' && (
          <div className="rounded-3xl border border-vol-line bg-vol-surface p-4 sm:p-7">

            {tab === 'settings' && (
              <div className="space-y-8">
                {/* Avatar */}
                <div id="profile-avatar-panel" className="scroll-mt-24">
                  <AvatarPanel ref={avatarRef} embedded onDirtyChange={onAvatarDirty} />
                </div>

                {/* Edit profile */}
                <div>
                  <h2 className="vol-h3 mb-4">Личные данные</h2>
                  <form id="profile-settings-form" onSubmit={saveProfile} className="space-y-4">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label htmlFor="pf-first" className={lbl}>Имя</label>
                        <input id="pf-first" value={firstName} onChange={e => setFirstName(e.target.value)} className={inp} placeholder="Иван" />
                      </div>
                      <div>
                        <label htmlFor="pf-last" className={lbl}>Фамилия</label>
                        <input id="pf-last" value={lastName} onChange={e => setLastName(e.target.value)} className={inp} placeholder="Иванов" />
                      </div>
                    </div>
                    <div>
                      <label htmlFor="pf-middle" className={lbl}>Отчество</label>
                      <input id="pf-middle" value={middleName} onChange={e => setMiddleName(e.target.value)} className={inp} placeholder="Иванович" maxLength={100} />
                    </div>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label htmlFor="pf-birth" className={lbl}>Год рождения</label>
                        <input id="pf-birth" type="number" inputMode="numeric" min={1920} max={new Date().getFullYear()} value={birthYear}
                          onChange={e => setBirthYear(e.target.value)} className={inp} placeholder="2000" />
                      </div>
                      <div>
                        <label htmlFor="pf-city" className={lbl}>Город проживания</label>
                        <select id="pf-city" value={city} onChange={e => setCity(e.target.value)} className={inp}>
                          <option value="">Не указан</option>
                          {cities.map(c => <option key={c} value={c}>{c}</option>)}
                        </select>
                      </div>
                    </div>
                    <div>
                      <label htmlFor="profile-phone" className={lbl}>Телефон</label>
                      <input id="profile-phone" type="tel" value={phone} onChange={e => { setPhone(e.target.value); if (phoneErr) setPhoneErr(''); }}
                        onBlur={() => setPhoneErr(phoneError(phone))} className={inp} placeholder={PHONE_PLACEHOLDER} maxLength={32} autoComplete="tel"
                        aria-invalid={phoneErr ? 'true' : undefined} aria-describedby="profile-phone-hint" />
                      <p id="profile-phone-hint" role={phoneErr ? 'alert' : undefined} className={`mt-1 text-meta ${phoneErr ? 'font-medium text-vol-warn' : 'text-vol-faint'}`}>
                        {phoneErr || `${PHONE_HINT} Телефон и год рождения видят только организаторы и администраторы.`}
                      </p>
                    </div>
                    <div>
                      <label htmlFor="pf-book" className={lbl}>Номер личной книжки добровольца</label>
                      <input id="pf-book" value={bookNumber} onChange={e => setBookNumber(e.target.value)} onBlur={() => setBookNumber(b => b.trim().toUpperCase())}
                        className={inp} maxLength={50} placeholder="V-00414" aria-describedby="pf-book-hint" />
                      <p id="pf-book-hint" className="mt-1 text-meta text-vol-faint">
                        Только свой номер, в виде V- и пять цифр (V-00414). Его выдаёт администратор после заявки на книжку; чужой номер сохранить нельзя.
                        {' '}Книжка уже есть на бумаге?{' '}
                        <button type="button" className="font-medium text-primary hover:underline"
                          onClick={() => document.getElementById('profile-booklet-scans')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
                          Загрузите её скан
                        </button> — администратор внесёт книжку с этим номером.
                      </p>
                    </div>
                    <div>
                      <label htmlFor="pf-bio" className={lbl}>О себе</label>
                      <textarea id="pf-bio" value={bio} onChange={e => setBio(e.target.value)} rows={3} maxLength={1000} className={area} placeholder="Расскажите немного о себе..." />
                    </div>
                    <div>
                      <label htmlFor="pf-social" className={lbl}>Социальные сети <span className="font-normal text-vol-faint">(по одной ссылке в строке, https, до 5)</span></label>
                      <textarea id="pf-social" value={socialText} onChange={e => setSocialText(e.target.value)} rows={3} className={area} placeholder="https://t.me/username" />
                    </div>

                    <section aria-labelledby="pf-visibility" className="scroll-mt-24 space-y-4 rounded-panel border border-primary/20 bg-vol-accent-soft p-3 sm:p-5">
                      <div>
                        <h3 id="pf-visibility" className="vol-h3 flex items-center gap-2"><i className="fas fa-eye text-primary text-base" aria-hidden />Видимость в публичном профиле</h3>
                        <p className="vol-text-sm mt-1">Вы всегда видите все свои данные. Посетители сайта — только отмеченное ниже; проверить можно в меню ⚙ → «Как видят другие».</p>
                      </div>
                    {user.role !== 'Volunteer' && (
                      <label className="flex cursor-pointer items-start gap-3 rounded-card border border-vol-line bg-vol-surface p-3 sm:p-4">
                        <input type="checkbox" className="mt-1 h-4 w-4 accent-primary" checked={isClosed} onChange={e => setIsClosed(e.target.checked)} />
                        <span>
                          <span className="block text-ctrl font-semibold text-vol-fg"><i className="fas fa-lock mr-1" aria-hidden />Закрыть профиль</span>
                          <span className="mt-0.5 block text-meta text-vol-muted">Посторонние увидят только имя и фото — и то лишь если они отмечены ниже. Администраторам профиль виден полностью.</span>
                        </span>
                      </label>
                    )}

                    <fieldset className="rounded-card border border-vol-line bg-vol-surface p-3 sm:p-4">
                      {/* float: заголовок внутри рамки, а не на ней — на телефоне он переносится и иначе ложится на линию */}
                      <legend className="float-left mb-1 w-full p-0 text-ctrl font-semibold text-vol-fg">Что видно другим посетителям сайта</legend>
                      <p className="clear-left mb-3 text-meta text-vol-muted">Отмеченное видят все посетители сайта. Снимите отметку, чтобы скрыть поле из публичного профиля. Год рождения и телефон публично не показываются никогда.</p>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {VISIBILITY_OPTIONS.map(o => (
                          <label key={o.key} className="flex min-h-9 cursor-pointer items-center gap-2.5 text-ctrl text-vol-fg">
                            <input type="checkbox" className="h-4 w-4 accent-primary" checked={publicFields.includes(o.key)}
                              onChange={() => setPublicFields(prev => prev.includes(o.key) ? prev.filter(k => k !== o.key) : [...prev, o.key])} />
                            {o.label}
                          </label>
                        ))}
                      </div>
                    </fieldset>
                    </section>
                  </form>
                </div>

                {/* Скан бумажной книжки: сохраняется сразу, без кнопки «Сохранить» */}
                <BookletScansPanel />

                {/* Одна кнопка для личных данных и аватара */}
                <div className="sticky bottom-0 -mx-4 flex flex-wrap items-center gap-3 border-t border-vol-line bg-vol-surface/95 px-4 py-4 backdrop-blur sm:-mx-7 sm:px-7">
                  {apiErr && <div role="alert" className="w-full break-words rounded-control border border-red-200 bg-red-50 p-3 text-ctrl text-vol-warn">{apiErr}</div>}
                  <Button type="submit" form="profile-settings-form" size="lg" loading={saving} disabled={!dirty && !avatarDirty} className="max-sm:flex-1">
                    {saving ? 'Сохранение…' : <><i className="fas fa-save" aria-hidden />Сохранить</>}
                  </Button>
                  <Button type="button" variant="secondary" size="lg" onClick={() => { resetForm(); avatarRef.current?.reset(); }} disabled={saving || (!dirty && !avatarDirty)} className="max-sm:flex-1">
                    Отменить изменения
                  </Button>
                  <p className="vol-meta" role="status" aria-live="polite">
                    {saving ? '' : dirty || avatarDirty ? 'Есть несохранённые изменения' : 'Все изменения сохранены'}
                  </p>
                </div>
              </div>
            )}

            {/* ── SECURITY ──────────────────────────────────── */}
            {tab === 'security' && (
              <div>
                <h2 className="vol-h3 mb-4">Смена пароля</h2>
                {(apiErr || pwErr) && (
                  <div role="alert" className="mb-4 rounded-control border border-red-200 bg-red-50 p-3 text-ctrl text-vol-warn">{apiErr || pwErr}</div>
                )}
                <form onSubmit={changePassword} className="space-y-4 max-w-md">
                  <div>
                    <label htmlFor="pw-current" className={lbl}>Текущий пароль</label>
                    <input id="pw-current" type="password" value={curPw} onChange={e => setCurPw(e.target.value)} required className={inp} placeholder="••••••••" autoComplete="current-password" />
                  </div>
                  <div>
                    <label htmlFor="pw-new" className={lbl}>Новый пароль <span className="font-normal text-vol-faint">(мин. 8)</span></label>
                    <input id="pw-new" type="password" value={newPw} onChange={e => setNewPw(e.target.value)} required className={inp} placeholder="••••••••" autoComplete="new-password" />
                  </div>
                  <div>
                    <label htmlFor="pw-confirm" className={lbl}>Повторите новый пароль</label>
                    <input id="pw-confirm" type="password" value={confPw} onChange={e => setConfPw(e.target.value)} required className={inp} placeholder="••••••••" autoComplete="new-password" />
                  </div>
                  <Button type="submit" size="lg" loading={pwLoading}>
                    {pwLoading ? 'Сохранение…' : <><i className="fas fa-key" aria-hidden />Изменить пароль</>}
                  </Button>
                </form>
              </div>
            )}

            {tab === 'security' && <SessionsPanel />}

            {tab === 'security' && (
              <div className="mt-8 border-t border-vol-line pt-6">
                <h2 className="vol-h3 mb-2">Выход на всех устройствах</h2>
                <p className="vol-text-sm mb-4">
                  Если вы входили с чужого компьютера или потеряли телефон — завершите все сеансы. Войти заново придётся и на этом устройстве.
                </p>
                {!confirmRevoke ? (
                  <Button variant="secondary" size="lg" onClick={() => setConfirmRevoke(true)}>
                    <i className="fas fa-right-from-bracket" aria-hidden />Выйти на всех устройствах
                  </Button>
                ) : (
                  <div role="alertdialog" aria-label="Подтверждение выхода на всех устройствах" className="flex flex-wrap items-center gap-3">
                    <span className="vol-text-sm">Завершить все сеансы, включая этот?</span>
                    <Button variant="danger" size="lg" onClick={revokeAll} loading={revoking}>Выйти везде</Button>
                    <Button variant="secondary" size="lg" onClick={() => setConfirmRevoke(false)} disabled={revoking}>Отмена</Button>
                  </div>
                )}
              </div>
            )}

            {tab === 'security' && (
              <div className="mt-8 border-t border-vol-line pt-6">
                <h2 className="vol-h3 mb-2">Скачать мои данные</h2>
                <p className="vol-text-sm mb-4">
                  Все сведения о вашем аккаунте: профиль, заявки на мероприятия, обращения и другое.
                </p>
                <DossierExportButtons onExport={usersApi.exportMyData} />
              </div>
            )}

            {/* ── DANGER ────────────────────────────────────── */}
            {tab === 'danger' && (
              <div className="space-y-6">
                {apiErr && <div role="alert" className="rounded-control border border-red-200 bg-red-50 p-3 text-ctrl text-vol-warn">{apiErr}</div>}
                <div className="rounded-panel border border-red-200 bg-red-50/40 p-4 sm:p-6">
                  <h2 className="vol-h3 mb-2 flex items-center gap-2"><i className="fas fa-trash-alt text-vol-warn" aria-hidden />Удаление аккаунта</h2>
                  <p className="vol-text-sm mb-4">
                    Это действие необратимо. Все ваши данные будут анонимизированы (GDPR). Для подтверждения введите слово{' '}
                    <strong className="text-vol-warn">{CONFIRM_WORD}</strong>.
                  </p>
                  <div className="flex max-w-sm items-center gap-3">
                    <input value={deleteInput} onChange={e => setDeleteInput(e.target.value)} placeholder={CONFIRM_WORD} aria-label={`Введите ${CONFIRM_WORD} для подтверждения`}
                      className="h-11 min-w-0 flex-1 rounded-control border-[1.5px] border-red-300 bg-vol-surface px-3.5 text-body-sm outline-none transition focus:ring-2 focus:ring-red-300" />
                    <Button variant="danger" size="lg" onClick={deleteAccount} loading={deleting} disabled={deleteInput !== CONFIRM_WORD} className="shrink-0">
                      {!deleting && <i className="fas fa-trash-alt" aria-hidden />}Удалить
                    </Button>
                  </div>
                </div>
              </div>
            )}

          </div>
            )}
          </>
        )}
      </div>
      <CancelParticipationDialog isOpen={cancelling !== null} eventTitle={cancelling?.eventTitle ?? ''} approved={cancelling?.status === 'Approved'}
        busy={cancelling !== null && withdrawingId === cancelling.id} error={cancelError} onConfirm={handleCancel} onClose={() => setCancelling(null)} />
      {coverEditor && (
        <PhotoEditorModal purpose="profileCover" mode={coverEditor}
          currentSrc={coverPreview ?? ownCover ?? user.coverUrl ?? null} currentCrop={user.coverCrop ?? null}
          onClose={() => setCoverEditor(null)}
          onApply={result => {
            setCoverEditor(null);
            if (result.file) void uploadCover(result.file, result.crop);
            else void changeCoverCrop(result.crop);
          }} />
      )}
    </div>
  );
}
