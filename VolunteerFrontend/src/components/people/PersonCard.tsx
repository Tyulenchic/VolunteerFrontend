import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Avatar } from '../ui/Avatar';
import { CroppedImage } from '../ImageCropper';
import { VolIcon, type IconName } from '../afisha/VolIcon';
import { ProfileMenu } from '../profile/ProfileMenu';
import { ShareProfileDialog, copyText, profileUrl } from '../profile/ShareProfileButton';
import { useNotification } from '../../context/NotificationContext';
import { plural } from '../../utils/afisha';
import type { PublicUserDto } from '../../types/user';
import type { PersonStats } from './personStats';
import defaultCover from '../../assets/profile/cover-default.webp';

export type PeopleView = 'grid' | 'list';

/** С этого числа подтверждённых мероприятий волонтёр получает бейдж «Активный волонтёр» (как достижение «Десятка»). */
export const ACTIVE_FROM = 10;

/* Стандартная обложка — широкая панорама; разным людям показываем разные её части, чтобы сетка не была однообразной. */
const COVER_POS = ['0% 50%', '22% 50%', '45% 50%', '68% 50%', '100% 50%'];
const coverPos = (id: string) => COVER_POS[[...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % COVER_POS.length];

export const personName = (u: PublicUserDto) => [u.lastName, u.firstName].filter(Boolean).join(' ') || 'Пользователь';

function RoleBadge({ user, stats }: { user: PublicUserDto; stats?: PersonStats }) {
  let tone = 'bg-vol-accent-soft text-primary-dark';
  let icon: IconName = 'heart';
  let label = 'Волонтёр';
  if (user.role === 'Organizer') { icon = 'flag'; label = 'Организатор'; }
  else if (user.role === 'Admin') { icon = 'award'; label = 'Администратор'; }
  else if ((stats?.events ?? 0) >= ACTIVE_FROM) { tone = 'bg-amber-100 text-amber-800'; icon = 'star'; label = 'Активный волонтёр'; }
  return (
    <span className={`inline-flex max-w-full items-center gap-1 rounded-full px-2.5 py-1 text-[12.5px] font-semibold leading-none ${tone}`}>
      <VolIcon n={icon} size={13} /><span className="truncate">{label}</span>
    </span>
  );
}

function StatsRow({ stats, compact = false }: { stats?: PersonStats; compact?: boolean }) {
  if (!stats) {
    return (
      <div className={`grid grid-cols-3 gap-2 ${compact ? 'w-full sm:w-64' : ''}`} aria-hidden>
        {[0, 1, 2].map(i => <span key={i} className="h-8 animate-pulse rounded-lg bg-vol-line" />)}
      </div>
    );
  }
  const items = [
    stats.events != null && { icon: 'calcheck' as IconName, n: stats.events, label: plural(stats.events, ['мероприятие', 'мероприятия', 'мероприятий']) },
    stats.orgs != null && { icon: 'users' as IconName, n: stats.orgs, label: plural(stats.orgs, ['организация', 'организации', 'организаций']) },
    stats.achievements != null && { icon: 'star' as IconName, n: stats.achievements, label: plural(stats.achievements, ['достижение', 'достижения', 'достижений']) },
  ].filter(Boolean) as Array<{ icon: IconName; n: number; label: string }>;
  if (items.length === 0) return <p className="text-meta text-vol-faint">Активность скрыта</p>;
  return (
    <dl className={`grid grid-cols-3 gap-1.5 ${compact ? 'w-full sm:w-64' : ''}`}>
      {items.map(s => (
        <div key={s.icon} className="flex min-w-0 flex-col-reverse">
          <dt className="mt-1.5 truncate text-[11.5px] leading-none text-vol-muted">{s.label}</dt>
          <dd className="flex items-center gap-1.5 font-display text-[15px] font-bold leading-none text-vol-head tabular-nums">
            <span className="text-vol-muted" aria-hidden><VolIcon n={s.icon} size={16} /></span>{s.n}
          </dd>
        </div>
      ))}
    </dl>
  );
}

interface Props {
  user: PublicUserDto;
  stats?: PersonStats;
  view: PeopleView;
  from: { path: string; label: string };
}

/**
 * Карточка человека в списках «Волонтёры» и «Организаторы»: обложка, круглое фото, имя, бейдж роли, город
 * и три цифры из профиля. Вся карточка — ссылка на профиль; «…» открывает меню (поделиться, скопировать ссылку).
 */
export function PersonCard({ user, stats, view, from }: Props) {
  const navigate = useNavigate();
  const { notify } = useNotification();
  const [sharing, setSharing] = useState(false);
  const name = personName(user);
  const to = `/users/${user.id}`;
  const orgNames = user.role !== 'Volunteer' && user.organizations?.length ? user.organizations.map(o => o.name).join(', ') : null;

  const menu = (
    <ProfileMenu label={`Действия: ${name}`} icon="fa-ellipsis" className="relative z-10"
      buttonClassName={view === 'grid' ? 'vol-photo-btn !h-8 !min-h-0 !w-9 !px-0 !rounded-[10px]' : 'grid h-9 w-9 place-items-center rounded-[10px] text-vol-muted transition hover:bg-vol-bg hover:text-vol-fg'}
      items={[
        { key: 'open', label: 'Открыть профиль', icon: 'fa-user', onSelect: () => navigate(to, { state: { from } }) },
        { key: 'share', label: 'Поделиться профилем', icon: 'fa-share-nodes', onSelect: () => setSharing(true) },
        { key: 'copy', label: 'Скопировать ссылку', icon: 'fa-link', onSelect: async () => {
          const ok = await copyText(profileUrl(user.id));
          notify(ok ? 'Ссылка на профиль скопирована' : 'Не получилось скопировать ссылку', ok ? 'success' : 'error');
        } },
      ]} />
  );
  const link = (
    <Link to={to} state={{ from }}
      className="text-inherit no-underline outline-none after:absolute after:inset-0 after:z-[1] after:rounded-[inherit] focus-visible:after:ring-2 focus-visible:after:ring-primary">
      {name}
    </Link>
  );
  const city = user.city && (
    <span className="inline-flex min-w-0 items-center gap-1 text-meta text-vol-muted">
      <VolIcon n="pin" size={14} /><span className="truncate">{user.city}</span>
    </span>
  );

  if (view === 'list') {
    return (
      <article className="group relative flex items-center gap-3 rounded-2xl border border-vol-line bg-vol-surface p-3 transition hover:border-primary/30 hover:shadow-raise focus-within:z-20 sm:gap-4 sm:p-4">
        <Avatar name={name} thumb={user.avatarThumbnailUrl} src={user.avatarUrl} crop={user.avatarCrop} size="lg"
          className="!h-14 !w-14 !text-xl ring-2 ring-white sm:!h-16 sm:!w-16" />
        <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:gap-5">
          <div className="min-w-0 flex-1">
            <h3 className="truncate font-display text-[16px] font-bold text-vol-head transition group-hover:text-primary sm:text-[17px]">{link}</h3>
            <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
              <RoleBadge user={user} stats={stats} />
              {city}
            </div>
            {(orgNames || user.bio) && <p className="mt-1.5 line-clamp-1 text-meta text-vol-muted max-sm:hidden">{orgNames ?? user.bio}</p>}
          </div>
          <StatsRow stats={stats} compact />
        </div>
        <div className="self-start">{menu}</div>
        <ShareProfileDialog userId={user.id} name={name} open={sharing} onClose={() => setSharing(false)} />
      </article>
    );
  }

  return (
    <article
      className="group relative flex h-full flex-col rounded-[20px] border border-vol-line bg-vol-surface shadow-[0_14px_32px_-24px_rgba(11,32,56,.5)] transition duration-300 hover:-translate-y-0.5 hover:border-primary/25 hover:shadow-raise focus-within:z-20">
      <div className="relative h-[88px] sm:h-[96px]">
        <div className="absolute inset-0 overflow-hidden rounded-t-[19px]">
          {user.coverUrl
            // своя обложка — в области, которую выбрал владелец
            ? <div className="absolute inset-0 transition duration-500 group-hover:scale-[1.04]"><CroppedImage src={user.coverUrl} crop={user.coverCrop} fill className="!rounded-none" /></div>
            : <img src={defaultCover} alt="" aria-hidden loading="lazy" style={{ objectPosition: coverPos(user.id) }}
                className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.04]" />}
        </div>
        <div className="absolute right-2.5 top-2.5">{menu}</div>
      </div>
      <div className="flex gap-3 px-4">
        <Avatar name={name} thumb={user.avatarThumbnailUrl} src={user.avatarUrl} crop={user.avatarCrop} size="lg"
          className="relative -mt-[34px] !h-[72px] !w-[72px] border-4 border-vol-surface bg-vol-surface !text-2xl shadow-[0_8px_20px_-10px_rgba(11,32,56,.45)]" />
        <div className="min-w-0 flex-1 pt-2.5">
          <h3 className="truncate font-display text-[16.5px] font-bold leading-tight text-vol-head transition group-hover:text-primary">{link}</h3>
          <div className="mt-1.5"><RoleBadge user={user} stats={stats} /></div>
        </div>
      </div>
      <div className="mt-2 flex min-w-0 flex-col gap-1 px-4 pl-[100px]">
        {city}
        {orgNames && (
          <span className="inline-flex min-w-0 items-center gap-1 text-meta text-vol-muted" title={orgNames}>
            <i className="fas fa-building-columns w-3.5 text-center text-[11px]" aria-hidden /><span className="truncate">{orgNames}</span>
          </span>
        )}
      </div>
      <div className="mt-auto px-4 pb-4 pt-3.5"><StatsRow stats={stats} /></div>
      <ShareProfileDialog userId={user.id} name={name} open={sharing} onClose={() => setSharing(false)} />
    </article>
  );
}
