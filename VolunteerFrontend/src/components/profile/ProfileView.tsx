import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Avatar } from '../ui/Avatar';
import { CroppedImage } from '../ImageCropper';
import { MediaPlaceholder } from '../ui/MediaPlaceholder';
import { PublicError } from '../PublicStates';
import { Spinner } from '../Spinner';
import { VolIcon, type IconName } from '../afisha/VolIcon';
import { CAT, plural } from '../../utils/afisha';
import { siteParts } from '../../utils/siteTime';
import { useProfileEvents } from './useProfileEvents';
import { ACHIEVEMENTS, earnedAchievements } from './achievements';
import defaultCover from '../../assets/profile/cover-default.webp';
import type { OrganizationSummary } from '../../types/organization';
import type { ProfileEventDto, PublicUserDto } from '../../types/user';

const ROLE_LABEL: Record<string, string> = { Volunteer: 'Волонтёр', Organizer: 'Организатор', Admin: 'Администратор' };
const ROLE_ICON: Record<string, IconName> = { Volunteer: 'heart', Organizer: 'flag', Admin: 'award' };

export const publicName = (u: Pick<PublicUserDto, 'firstName' | 'lastName' | 'middleName'>) =>
  [u.lastName, u.firstName].filter(Boolean).join(' ') || 'Пользователь';

const fmtDate = (s: string) => new Date(s).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }).replace(' г.', '');
const fmtTime = (s: string) => new Date(s).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });

export interface ProfileTab {
  key: string;
  label: string;
  icon: IconName;
  content: ReactNode;
}

export interface ProfileViewProps {
  user: PublicUserDto;
  /** Владелец смотрит свою страницу: другие подписи пустых состояний и подсказки. */
  isOwner?: boolean;
  /** Кнопки справа от имени (поделиться, редактировать, настройки, пожаловаться). */
  actions?: ReactNode;
  /** Поверх обложки, в правом верхнем углу (владельцу — «Сменить обложку»). */
  coverAction?: ReactNode;
  /** Обложка, выбранная только что и ещё не сохранённая (предпросмотр). */
  coverPreview?: string | null;
  /** Поверх аватара, в правом нижнем углу (владельцу — карандаш). */
  avatarAction?: ReactNode;
  /** Дополнительные бейджи рядом с ролью. */
  badges?: ReactNode;
  /** Владельцу — его фото до проверки модератором. */
  avatarSrcOverride?: string | null;
  /** Вкладки только для владельца (заявки и т. п.) — встают после основных. */
  extraTabs?: ProfileTab[];
  /** Дополнение вкладки «Информация» (владельцу — статус аккаунта, книжка добровольца). */
  infoExtra?: ReactNode;
  /** Уровень заголовка с именем: 1 на странице профиля, 2 — в предпросмотре внутри кабинета. */
  headingLevel?: 1 | 2;
  /** Список мероприятий ещё загружается (владелец: свои заявки). */
  eventsPending?: boolean;
  /** Мероприятия не загрузились: вместо нуля и «пусто» показывается ошибка с «Повторить». */
  onEventsRetry?: () => void;
  /** Заменить содержимое вкладки «Организации» (владельцу — управление организациями и заявками). */
  organizationsContent?: ReactNode;
}

/**
 * Профиль в духе соцсетей: широкая обложка, круглое фото поверх неё, имя, роль и город, кнопки справа,
 * три цифры (мероприятия, организации, достижения) и вкладки. Главная вкладка — лента мероприятий с подтверждённым
 * участием: фото, название, дата; клик открывает мероприятие. Скрытые владельцем данные приходят с сервера
 * пустыми (null) и здесь не показываются — компонент не обходит настройки приватности.
 */
export function ProfileView({
  user, isOwner = false, actions, coverAction, coverPreview, avatarAction, badges, avatarSrcOverride,
  extraTabs = [], infoExtra, headingLevel = 1, eventsPending = false, onEventsRetry, organizationsContent,
}: ProfileViewProps) {
  const name = publicName(user);
  const nameHidden = !user.firstName && !user.lastName;
  const orgs = user.organizations ?? null;
  const { items: events, loading: eventsLoading } = useProfileEvents(user.events ?? null);
  const H = headingLevel === 1 ? 'h1' : 'h2';
  const cover = coverPreview ?? user.coverUrl ?? null;

  const tabs: ProfileTab[] = user.isClosed ? [] : [
    { key: 'events', label: isOwner ? 'Мои мероприятия' : 'Мероприятия', icon: 'calcheck',
      content: eventsPending
        ? <div className="flex justify-center py-12"><Spinner /></div>
        : <EventsSection events={events} loading={eventsLoading} isOwner={isOwner} onRetry={onEventsRetry} /> },
    { key: 'organizations', label: 'Организации', icon: 'users', content: organizationsContent ?? <OrganizationsSection orgs={orgs} isOwner={isOwner} /> },
    { key: 'achievements', label: 'Достижения', icon: 'award', content: onEventsRetry
      ? <PublicError message="Не удалось загрузить мероприятия: достижения считаются по ним." onRetry={onEventsRetry} />
      : <AchievementsSection events={events} orgs={orgs} isOwner={isOwner} /> },
    { key: 'info', label: 'Информация', icon: 'user', content: <InfoSection user={user} isOwner={isOwner} extra={infoExtra} /> },
    ...extraTabs,
  ];
  const [tab, setTab] = useState('events');
  const current = tabs.find(t => t.key === tab) ?? tabs[0];

  // Мероприятия не загрузились — их числа неизвестны, ноль был бы неправдой.
  const known = onEventsRetry ? null : events;
  const stats = [
    known && { icon: 'calcheck' as IconName, n: String(known.length), label: plural(known.length, ['Завершённое мероприятие', 'Завершённых мероприятия', 'Завершённых мероприятий']) },
    orgs && { icon: 'users' as IconName, n: String(orgs.length), label: plural(orgs.length, ['Организация', 'Организации', 'Организаций']) },
    // Достижения считаются, только когда мероприятия открыты: иначе цифра была бы заниженной.
    known && (() => { const n = earnedAchievements({ events: known, orgs: orgs ?? [] }); return { icon: 'award' as IconName, n: String(n), label: plural(n, ['Достижение', 'Достижения', 'Достижений']) }; })(),
  ].filter(Boolean) as Array<{ icon: IconName; n: string; label: string }>;

  return (
    <div className="vol-profile">
      {/* ── Обложка ── */}
      {/* Карандаш вынесен из рамки с overflow-hidden, чтобы его меню не обрезалось на низкой обложке телефона. */}
      <div className="vol-profile-cover-wrap relative">
        <div className="vol-profile-cover-photo relative h-[150px] overflow-hidden rounded-[22px] sm:h-[200px] lg:h-[236px]">
          {/* Показывается область, выбранная владельцем; без неё — картинка по центру. Своя рамка у каждого размера экрана. */}
          <CroppedImage src={cover ?? defaultCover} crop={cover ? user.coverCrop : null} fill className="!rounded-none" />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/25 via-transparent to-transparent" aria-hidden />
        </div>
        {coverAction && <div className="vol-cover-action absolute right-3 top-3 sm:right-4 sm:top-4">{coverAction}</div>}
      </div>

      {/* ── Шапка: фото, имя, кнопки ── */}
      <div className="relative px-1 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-start gap-x-4 gap-y-4 sm:gap-x-5 lg:flex-nowrap lg:gap-6">
          <div className="relative -mt-[40px] w-fit shrink-0 sm:-mt-[52px] lg:-mt-[60px]">
            <Avatar name={nameHidden ? '?' : name} thumb={user.avatarThumbnailUrl} src={user.avatarUrl ?? avatarSrcOverride} crop={user.avatarCrop}
              size="xl" className="!h-[84px] !w-[84px] border-4 border-white bg-white !text-3xl shadow-[0_10px_26px_-10px_rgba(11,32,56,.35)] sm:!h-[108px] sm:!w-[108px] sm:!text-4xl lg:!h-[124px] lg:!w-[124px]" />
            {avatarAction && <div className="absolute -bottom-1 -right-1 sm:bottom-0 sm:right-0">{avatarAction}</div>}
          </div>

          <div className="min-w-0 flex-1 pt-2 sm:pt-3 lg:pt-4">
            <H className="font-display text-[1.375rem] font-extrabold leading-tight tracking-[-.015em] text-vol-head sm:text-[1.875rem] lg:text-[2rem] break-words">{name}</H>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-vol-accent-soft px-3.5 py-1.5 text-ctrl font-semibold text-primary-dark">
                <VolIcon n={ROLE_ICON[user.role] ?? 'user'} size={15} />{ROLE_LABEL[user.role]}
              </span>
              {badges}
            </div>
            {user.city && (
              <p className="mt-2 flex items-center gap-1.5 text-body-sm text-vol-muted">
                <VolIcon n="pin" size={16} />{user.city}, ПМР
              </p>
            )}
          </div>

          {actions && <div className="flex w-full items-center gap-2 sm:flex-wrap sm:gap-2.5 lg:w-auto lg:shrink-0 lg:pt-5 max-sm:[&>*:first-child]:flex-1">{actions}</div>}
        </div>

        {user.bio && !user.isClosed && <p className="vol-text mt-4 max-w-[70ch] whitespace-pre-line break-words lg:ml-[148px]">{user.bio}</p>}

        {stats.length > 0 && !user.isClosed && (
          <dl className={`mt-5 grid gap-2 sm:gap-4 lg:ml-[148px] lg:max-w-[860px] ${stats.length === 3 ? 'grid-cols-3' : stats.length === 2 ? 'grid-cols-2' : 'grid-cols-1 sm:max-w-xs'}`}>
            {stats.map(s => (
              <div key={s.label} className="flex flex-col items-start gap-1.5 rounded-2xl border border-primary/10 bg-vol-accent-soft px-3 py-3 sm:flex-row sm:items-center sm:gap-3.5 sm:px-5 sm:py-4">
                <span className="hidden h-11 w-11 shrink-0 place-items-center rounded-full bg-white text-primary shadow-[0_4px_12px_rgba(11,32,56,.06)] sm:grid" aria-hidden>
                  <VolIcon n={s.icon} size={20} />
                </span>
                <div className="min-w-0">
                  <dd className="font-display text-[1.25rem] font-bold leading-none text-vol-head tabular-nums sm:text-[1.5rem]">{s.n}</dd>
                  <dt className="mt-1 text-[12px] leading-snug text-vol-muted sm:text-meta">{s.label}</dt>
                </div>
              </div>
            ))}
          </dl>
        )}
      </div>

      {user.isClosed ? (
        <section className="mt-8 rounded-2xl border border-vol-line bg-vol-surface px-6 py-10 text-center">
          <span className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-vol-accent-soft text-vol-accent" aria-hidden>
            <i className="fas fa-lock text-xl" />
          </span>
          <p className="vol-h3">Профиль закрыт</p>
          <p className="vol-text-sm mx-auto mt-1 max-w-[40ch]">Пользователь ограничил доступ к своей странице.</p>
        </section>
      ) : (
        <>
          {/* ── Вкладки ── */}
          <div className="relative mt-8 border-b border-vol-line after:pointer-events-none after:absolute after:inset-y-0 after:right-0 after:w-10 after:bg-gradient-to-l after:from-vol-bg after:to-transparent md:after:hidden">
            <div role="tablist" aria-label="Разделы профиля" className="no-scrollbar -mb-px flex gap-1 overflow-x-auto pr-8 sm:gap-3 md:pr-0">
              {tabs.map(t => {
                const active = t.key === current?.key;
                return (
                  <button key={t.key} type="button" role="tab" id={`ptab-${t.key}`} aria-selected={active} aria-controls="profile-tabpanel"
                    onClick={e => { setTab(t.key); e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' }); }}
                    className={`flex shrink-0 items-center gap-2 border-b-[3px] px-3 pb-3.5 pt-2 text-[15px] font-semibold whitespace-nowrap transition sm:px-4 ${
                      active ? 'border-primary text-primary' : 'border-transparent text-vol-muted hover:text-vol-fg'}`}>
                    <VolIcon n={t.icon} size={19} />{t.label}
                  </button>
                );
              })}
            </div>
          </div>
          <div id="profile-tabpanel" role="tabpanel" aria-labelledby={current ? `ptab-${current.key}` : undefined} className="pt-7">
            {current?.content}
          </div>
        </>
      )}
    </div>
  );
}

/* ───────────────────────────── Мероприятия ───────────────────────────── */

const PAGE = 8;

function EventsSection({ events, loading, isOwner, onRetry }: { events: ProfileEventDto[] | null; loading: boolean; isOwner: boolean; onRetry?: () => void }) {
  const [view, setView] = useState<'grid' | 'list'>(() => {
    try { return localStorage.getItem('profile-events-view') === 'list' ? 'list' : 'grid'; } catch { return 'grid'; }
  });
  const [shown, setShown] = useState(PAGE);
  const [year, setYear] = useState<number | null>(null);
  useEffect(() => { try { localStorage.setItem('profile-events-view', view); } catch { /* приватный режим */ } }, [view]);

  const years = useMemo(() => [...new Set((events ?? []).filter(e => e.startsAt).map(e => siteParts(e.startsAt).y))].sort((a, b) => b - a), [events]);
  const list = (events ?? []).filter(e => year == null || siteParts(e.startsAt).y === year);

  if (events === null) {
    return (
      <EmptyState icon="handheart" title="Участие скрыто">
        {isOwner
          ? 'Посетители не видят ваши мероприятия. Включить показ можно в настройках профиля → «Видимость в публичном профиле».'
          : 'Пользователь решил не показывать, в каких мероприятиях участвовал.'}
      </EmptyState>
    );
  }

  return (
    <section aria-labelledby="profile-events-title">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h2 id="profile-events-title" className="font-display text-[1.375rem] font-bold text-vol-head sm:text-[1.625rem]">Участие в мероприятиях</h2>
        <div className="flex items-center gap-2">
          {years.length > 1 && (
            <div className="hidden items-center gap-1 sm:flex" role="group" aria-label="Год">
              {[null, ...years].map(y => (
                <button key={y ?? 'all'} type="button" onClick={() => { setYear(y); setShown(PAGE); }} aria-pressed={year === y}
                  className={`h-9 rounded-full px-3.5 text-ctrl font-medium transition ${year === y ? 'bg-vol-head text-white' : 'text-vol-muted hover:bg-vol-accent-soft'}`}>
                  {y ?? 'Все'}
                </button>
              ))}
            </div>
          )}
          {events.length > 0 && (
            <div className="flex rounded-xl border border-vol-line bg-vol-surface p-1" role="group" aria-label="Вид ленты">
              {(['grid', 'list'] as const).map(v => (
                <button key={v} type="button" onClick={() => setView(v)} aria-pressed={view === v} aria-label={v === 'grid' ? 'Плиткой' : 'Списком'}
                  className={`grid h-9 w-11 place-items-center rounded-lg transition ${view === v ? 'bg-vol-accent-soft text-primary' : 'text-vol-muted hover:text-vol-fg'}`}>
                  <i className={`fas ${v === 'grid' ? 'fa-table-cells-large' : 'fa-bars'}`} aria-hidden />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {onRetry ? (
        <PublicError message="Не удалось загрузить мероприятия." onRetry={onRetry} />
      ) : events.length === 0 ? (
        <EmptyState icon="calcheck" title={isOwner ? 'Здесь появятся ваши добрые дела' : 'Пока нет завершённых мероприятий'}
          action={isOwner ? <Link to="/events" className="btn btn-primary btn-lg no-underline">Найти мероприятие</Link> : undefined}>
          {isOwner
            ? 'После мероприятия организатор подтвердит ваше участие — и оно попадёт в ленту с фото.'
            : 'Мероприятия появятся здесь после того, как организатор подтвердит участие.'}
        </EmptyState>
      ) : view === 'grid' ? (
        <ul className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {list.slice(0, shown).map(e => <li key={e.eventId}><EventCard e={e} /></li>)}
        </ul>
      ) : (
        <ul className="space-y-3">
          {list.slice(0, shown).map(e => <li key={e.eventId}><EventRow e={e} /></li>)}
        </ul>
      )}

      {loading && events.length > 0 && <p className="vol-meta mt-3 flex items-center gap-2"><Spinner />Загружаем фото мероприятий…</p>}
      {list.length > shown && (
        <div className="mt-6 flex justify-center">
          <button type="button" onClick={() => setShown(s => s + PAGE)} className="vol-profile-btn">
            Показать ещё {Math.min(PAGE, list.length - shown)}
          </button>
        </div>
      )}
    </section>
  );
}

function ParticipatedPill() {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/95 py-1 pl-1 pr-2.5 text-[12.5px] font-semibold text-vol-fg shadow-sm backdrop-blur">
      <span className="grid h-[18px] w-[18px] place-items-center rounded-full bg-vol-green text-white"><VolIcon n="check" size={11} /></span>
      Участвовал(а)
    </span>
  );
}

/**
 * Ссылка на мероприятие из ленты. Мероприятие, убранное в архив, закрыто для сайта: карточка остаётся (участие было),
 * но без ссылки на страницу, которая ответила бы «не найдено».
 */
function EventLink({ e, className, children }: { e: ProfileEventDto; className: string; children: ReactNode }) {
  if (e.isAvailable === false) {
    return <div className={className} title="Мероприятие завершено и перенесено в архив">{children}</div>;
  }
  return <Link to={`/events/${e.eventId}`} className={className}>{children}</Link>;
}

function EventCard({ e }: { e: ProfileEventDto }) {
  const cat = e.category ? CAT[e.category as keyof typeof CAT] : undefined;
  return (
    <EventLink e={e} className="group relative block aspect-[4/5] overflow-hidden rounded-2xl bg-vol-accent-soft no-underline shadow-[0_1px_2px_rgba(11,32,56,.06)] transition hover:-translate-y-0.5 hover:shadow-[0_18px_36px_-16px_rgba(11,32,56,.45)] sm:aspect-[10/8]">
      <CroppedImage src={e.imageUrl ?? e.imageThumbnailUrl} crop={e.imageTileCrop} focus={e.imageCrop} fill alt=""
        className="!rounded-none transition duration-500 group-hover:scale-[1.04]"
        placeholder={<MediaPlaceholder kind="event" icon={cat?.icon} />} />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-black/80 via-black/35 to-transparent" aria-hidden />
      <div className="absolute left-2.5 top-2.5 sm:left-3 sm:top-3"><ParticipatedPill /></div>
      <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 p-3 text-white sm:p-4">
        <div className="min-w-0">
          <h3 className="font-display text-[14.5px] font-bold leading-snug line-clamp-2 break-words sm:text-[17px]">{e.title}</h3>
          <p className="mt-1 flex items-center gap-1.5 text-[12.5px] text-white/85 sm:text-[13.5px]">
            <VolIcon n="cal" size={14} /><time dateTime={e.startsAt}>{e.startsAt ? fmtDate(e.startsAt) : '…'}</time>
          </p>
        </div>
        {!!e.photosCount && (
          <span className="flex shrink-0 items-center gap-1 text-[13px] font-semibold text-white/90"><VolIcon n="image" size={15} />+{e.photosCount}</span>
        )}
      </div>
      {e.isAvailable !== false && (
        <span className="pointer-events-none absolute right-3 top-3 hidden h-8 items-center gap-1 rounded-full bg-black/45 px-3 text-[12.5px] font-semibold text-white opacity-0 backdrop-blur transition group-hover:opacity-100 sm:inline-flex">
          Подробнее<VolIcon n="arrow" size={13} />
        </span>
      )}
    </EventLink>
  );
}

function EventRow({ e }: { e: ProfileEventDto }) {
  const cat = e.category ? CAT[e.category as keyof typeof CAT] : undefined;
  return (
    <EventLink e={e} className="group flex items-stretch gap-4 overflow-hidden rounded-2xl border border-vol-line bg-vol-surface p-2.5 no-underline transition hover:border-primary/30 hover:shadow-[0_12px_28px_-18px_rgba(11,32,56,.45)] sm:p-3">
      <div className="relative aspect-[4/3] w-28 shrink-0 overflow-hidden rounded-xl bg-vol-accent-soft sm:w-40">
        <CroppedImage src={e.imageUrl ?? e.imageThumbnailUrl} crop={e.imageCrop} fill alt="" className="!rounded-none"
          placeholder={<MediaPlaceholder kind="event" icon={cat?.icon} />} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-1.5 py-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-vol-green-soft px-2 py-0.5 text-[12px] font-semibold text-vol-green"><VolIcon n="check" size={12} />Участвовал(а)</span>
          {cat && <span className="inline-flex items-center gap-1 text-[12px] font-semibold uppercase tracking-wide text-vol-faint"><VolIcon n={cat.icon} size={12} />{cat.label}</span>}
        </div>
        <h3 className="font-display text-[15px] font-bold leading-snug text-vol-head line-clamp-2 group-hover:text-primary sm:text-[17px]">{e.title}</h3>
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-meta text-vol-muted">
          <span className="inline-flex items-center gap-1.5"><VolIcon n="cal" size={14} />{e.startsAt ? `${fmtDate(e.startsAt)}, ${fmtTime(e.startsAt)}` : '…'}</span>
          {e.location && <span className="inline-flex min-w-0 items-center gap-1.5"><VolIcon n="pin" size={14} /><span className="truncate">{e.location}</span></span>}
        </p>
      </div>
      {e.isAvailable === false
        ? <span className="hidden shrink-0 items-center pr-2 text-meta text-vol-faint sm:flex">В архиве</span>
        : <span className="hidden shrink-0 items-center pr-2 text-ctrl font-semibold text-primary sm:flex">Подробнее<VolIcon n="arrow" size={15} className="ml-1 transition group-hover:translate-x-0.5" /></span>}
    </EventLink>
  );
}

/* ───────────────────────────── Организации ───────────────────────────── */

function OrganizationsSection({ orgs, isOwner }: { orgs: OrganizationSummary[] | null; isOwner: boolean }) {
  if (orgs === null) {
    return <EmptyState icon="users" title="Организации скрыты">{isOwner ? 'Посетители не видят ваши организации — это можно изменить в настройках профиля.' : 'Пользователь решил не показывать организации.'}</EmptyState>;
  }
  if (orgs.length === 0) {
    return (
      <EmptyState icon="users" title="Пока без организации"
        action={isOwner ? <Link to="/organizations" className="btn btn-primary btn-lg no-underline">Выбрать организацию</Link> : undefined}>
        {isOwner ? 'Вступите в волонтёрскую организацию, чтобы первыми узнавать о её мероприятиях.' : 'Пользователь пока не состоит ни в одной организации.'}
      </EmptyState>
    );
  }
  return (
    <section aria-labelledby="profile-orgs-title">
      <h2 id="profile-orgs-title" className="mb-5 font-display text-[1.375rem] font-bold text-vol-head sm:text-[1.625rem]">Организации</h2>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {orgs.map(o => (
          <li key={o.id}>
            <Link to={`/organizations/${o.id}`} className="group flex items-center gap-4 rounded-2xl border border-vol-line bg-vol-surface p-4 no-underline transition hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-[0_14px_30px_-18px_rgba(11,32,56,.45)]">
              <Avatar name={o.name} thumb={o.logoThumbnailUrl} src={o.logoUrl} crop={o.logoCrop} size="lg" className="!h-16 !w-16 border border-vol-line !text-xl" />
              <div className="min-w-0 flex-1">
                <p className="font-display text-[15.5px] font-bold leading-snug text-vol-head line-clamp-2 group-hover:text-primary">{o.name}</p>
                <p className="mt-1 text-meta text-vol-muted">Участник организации</p>
              </div>
              <VolIcon n="chevron" size={18} className="shrink-0 text-vol-faint transition group-hover:translate-x-0.5 group-hover:text-primary" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ───────────────────────────── Достижения ───────────────────────────── */

function AchievementsSection({ events, orgs, isOwner }: { events: ProfileEventDto[] | null; orgs: OrganizationSummary[] | null; isOwner: boolean }) {
  const ctx = { events: events ?? [], orgs: orgs ?? [] };
  const list = ACHIEVEMENTS.map(a => ({ ...a, ...a.progress(ctx) }));
  const earned = list.filter(a => a.value >= a.goal);
  const shown = isOwner ? list : earned;
  return (
    <section aria-labelledby="profile-ach-title">
      <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="profile-ach-title" className="font-display text-[1.375rem] font-bold text-vol-head sm:text-[1.625rem]">Достижения</h2>
        <p className="text-body-sm text-vol-muted">Получено {earned.length} из {list.length}</p>
      </div>
      {shown.length === 0 ? (
        <EmptyState icon="award" title="Достижений пока нет">Они появятся после первых подтверждённых мероприятий.</EmptyState>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {shown.map(a => {
            const done = a.value >= a.goal;
            const pct = Math.min(100, Math.round((a.value / a.goal) * 100));
            return (
              <li key={a.key} className={`relative flex flex-col items-center rounded-2xl border p-4 text-center sm:p-5 ${done ? 'border-transparent bg-vol-surface shadow-[0_10px_28px_-18px_rgba(11,32,56,.45)]' : 'border-dashed border-vol-line bg-vol-bg/60'}`}>
                <span className={`grid h-16 w-16 place-items-center rounded-full ${done ? `${a.tone} text-white shadow-[0_8px_20px_-8px_rgba(11,32,56,.5)]` : 'bg-vol-line/60 text-vol-faint'}`} aria-hidden>
                  <VolIcon n={a.icon} size={28} />
                </span>
                <p className={`mt-3 font-display text-[15px] font-bold leading-tight ${done ? 'text-vol-head' : 'text-vol-muted'}`}>{a.title}</p>
                <p className="mt-1 text-meta leading-snug text-vol-muted">{a.hint}</p>
                {!done && (
                  <div className="mt-3 w-full">
                    <div className="h-1.5 overflow-hidden rounded-full bg-vol-line"><div className="h-full rounded-full bg-primary/70" style={{ width: `${pct}%` }} /></div>
                    <p className="mt-1 text-[12px] tabular-nums text-vol-faint">{Math.min(a.value, a.goal)} / {a.goal}</p>
                  </div>
                )}
                {done && <span className="absolute right-3 top-3 grid h-5 w-5 place-items-center rounded-full bg-vol-green text-white" aria-label="Получено"><VolIcon n="check" size={12} /></span>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/* ───────────────────────────── Информация ───────────────────────────── */

function InfoSection({ user, isOwner, extra }: { user: PublicUserDto; isOwner: boolean; extra?: ReactNode }) {
  const facts: Array<{ icon: IconName; label: string; value: string }> = [
    user.city && { icon: 'pin' as IconName, label: 'Город', value: user.city },
    user.birthYear && { icon: 'cal' as IconName, label: 'Год рождения', value: String(user.birthYear) },
    user.phoneNumber && { icon: 'phone' as IconName, label: 'Телефон', value: user.phoneNumber },
    user.bookNumber && { icon: 'idcard' as IconName, label: 'Книжка добровольца', value: `№ ${user.bookNumber}` },
    { icon: 'calcheck' as IconName, label: 'На сайте с', value: fmtDate(user.createdAt) },
  ].filter(Boolean) as Array<{ icon: IconName; label: string; value: string }>;

  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <section className="rounded-2xl border border-vol-line bg-vol-surface p-5 sm:p-6 lg:col-span-2">
        <h2 className="vol-h3 mb-3">О себе</h2>
        {user.bio
          ? <p className="vol-text whitespace-pre-line">{user.bio}</p>
          : <p className="vol-text-sm">{isOwner ? 'Расскажите о себе в настройках профиля — что вам интересно и чем вы помогаете.' : 'Пользователь пока ничего не рассказал о себе.'}</p>}
        {user.socialLinks.length > 0 && (
          <ul className="mt-5 flex flex-wrap gap-2">
            {user.socialLinks.map(link => (
              <li key={link}>
                <a href={link} target="_blank" rel="noopener noreferrer nofollow"
                  className="inline-flex max-w-full items-center gap-2 rounded-full border border-vol-line bg-vol-bg px-3.5 py-1.5 text-ctrl text-vol-fg no-underline hover:border-primary/40 hover:text-primary">
                  <i className={`${socialIcon(link)} text-primary`} aria-hidden /><span className="truncate">{link.replace(/^https?:\/\/(www\.)?/, '')}</span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="rounded-2xl border border-vol-line bg-vol-surface p-5 sm:p-6">
        <h2 className="vol-h3 mb-4">Сведения</h2>
        <dl className="space-y-3.5">
          {facts.map(f => (
            <div key={f.label} className="flex items-start gap-3">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-vol-accent-soft text-primary" aria-hidden><VolIcon n={f.icon} size={15} /></span>
              <div className="min-w-0">
                <dt className="vol-meta">{f.label}</dt>
                <dd className="text-body-sm text-vol-fg break-words">{f.value}</dd>
              </div>
            </div>
          ))}
        </dl>
      </section>
      {extra && <div className="lg:col-span-3">{extra}</div>}
    </div>
  );
}

function socialIcon(link: string) {
  if (/t\.me|telegram/i.test(link)) return 'fab fa-telegram';
  if (/vk\.com|vk\.ru/i.test(link)) return 'fab fa-vk';
  if (/instagram/i.test(link)) return 'fab fa-instagram';
  if (/youtube|youtu\.be/i.test(link)) return 'fab fa-youtube';
  if (/tiktok/i.test(link)) return 'fab fa-tiktok';
  return 'fas fa-link';
}

/* ───────────────────────────── Общее ───────────────────────────── */

function EmptyState({ icon, title, children, action }: { icon: IconName; title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="vol-media-empty relative overflow-hidden rounded-2xl border border-vol-line px-6 py-12 text-center">
      <span className="mx-auto mb-4 grid h-16 w-16 place-items-center rounded-2xl bg-white/85 text-vol-accent shadow-[0_6px_18px_rgba(11,32,56,.08)]" aria-hidden>
        <VolIcon n={icon} size={28} />
      </span>
      <p className="vol-h3">{title}</p>
      <p className="vol-text-sm mx-auto mt-1.5 max-w-[46ch]">{children}</p>
      {action && <div className="mt-5">{action}</div>}
    </section>
  );
}
