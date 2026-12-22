import type { MouseEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import type { EventResponseDto, ParticipationResponseDto } from '../../types/event';
import { CAT, MONTH_SHORT, plural, seatsLeft, timeOf } from '../../utils/afisha';
import { VolIcon } from './VolIcon';
import { CroppedImage } from '../ImageCropper';
import { MediaPlaceholder } from '../ui/MediaPlaceholder';
import { useEventCategories } from '../../utils/eventCategories';
import { applyButton } from './Ticket';
import { siteParts } from '../../utils/siteTime';

interface Props {
  e: EventResponseDto;
  mine?: ParticipationResponseDto;
  busy?: boolean;
  /** Свои заявки не загрузились: неизвестно, подана ли заявка, поэтому «Подать заявку» не предлагаем. */
  mineUnknown?: boolean;
  onToggle: (e: EventResponseDto) => void;
  /** id для перехода из календаря к дню (ставится на первую плитку дня). */
  anchorId?: string;
}

/**
 * Мероприятие плиткой 4:5, как пост в Instagram: фото крупно (вертикальные снимки помещаются почти целиком), поверх —
 * дата, категория, название, время и место; под фото — кнопка заявки и места. Клик по плитке открывает мероприятие.
 */
export function EventTile({ e, mine, busy = false, mineUnknown = false, onToggle, anchorId }: Props) {
  const navigate = useNavigate();
  const categories = useEventCategories();
  const cat = e.category ? (CAT[e.category as keyof typeof CAT] ?? { label: categories.labelOf(e.category), icon: 'tag' as const }) : undefined;
  const left = seatsLeft(e);
  const closed = left === 0;
  const low = left != null && left > 0 && left <= 5;
  const { btnClass, btnText, disabled, title, checked } = applyButton(mine, closed, busy, mineUnknown);
  const start = new Date(e.startsAt);
  const seats = e.maxParticipants == null ? 'Без лимита' : closed ? 'Мест нет' : `${left} ${plural(left ?? 0, ['место', 'места', 'мест'])}`;

  const open = (ev: MouseEvent<HTMLElement>) => {
    if ((ev.target as HTMLElement).closest('button, a, input, select, textarea')) return;
    if (window.getSelection()?.toString()) return;
    navigate(`/events/${e.id}`);
  };

  return (
    <article id={anchorId} onClick={open}
      className="group flex scroll-mt-24 cursor-pointer flex-col overflow-hidden rounded-2xl border border-vol-line bg-vol-surface transition hover:-translate-y-0.5 hover:shadow-[0_18px_40px_-18px_rgba(11,32,56,.35)]">
      <div className="relative aspect-[4/5] overflow-hidden">
        {/* Полное фото, а не миниатюра: плитка крупная. Свой кадр 4:5 (вертикальное фото помещается почти целиком);
            без него — фото заполняет плитку вокруг центра основного кадра, а не узкая полоса из широкого кадра. */}
        <CroppedImage src={e.imageUrl ?? e.imageThumbnailUrl} crop={e.imageTileCrop} focus={e.imageCrop} fill alt={e.title}
          className="!rounded-none transition duration-500 group-hover:scale-[1.03]"
          placeholder={<MediaPlaceholder kind="event" icon={cat?.icon} />} />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-3/5 bg-gradient-to-t from-black/80 via-black/40 to-transparent" aria-hidden />
        <p className="absolute left-3 top-3 grid min-w-[3.1rem] place-items-center rounded-xl bg-white/95 px-2 py-1.5 text-center leading-none text-vol-fg shadow-sm">
          <span className="font-display text-[1.25rem] font-extrabold tabular-nums">{siteParts(start).d}</span>
          <span className="mt-0.5 text-[11px] font-semibold uppercase text-vol-muted">{MONTH_SHORT[siteParts(start).m - 1]}</span>
        </p>
        {(low || closed) && (
          <p className={`absolute right-3 top-3 rounded-full px-2.5 py-1 text-[11.5px] font-semibold ${closed ? 'bg-black/60 text-white' : 'bg-amber-400 text-black'}`}>{seats}</p>
        )}
        <div className="absolute inset-x-0 bottom-0 p-4 text-white">
          {cat && <p className="mb-1 flex items-center gap-1.5 text-[11.5px] font-semibold uppercase tracking-wide text-white/85"><VolIcon n={cat.icon} size={12} />{cat.label}</p>}
          <h3 className="font-display text-[15.5px] font-bold leading-snug line-clamp-2 break-words">{e.title}</h3>
          <p className="mt-1.5 flex min-w-0 items-center gap-1.5 text-[12.5px] text-white/85">
            <VolIcon n="clock" size={13} className="shrink-0" /><span className="tabular-nums">{timeOf(e.startsAt)}</span>
            <span aria-hidden>·</span><span className="truncate">{e.location}</span>
          </p>
        </div>
      </div>
      <div className="flex items-center gap-3 p-3">
        <button type="button" disabled={disabled} onClick={() => onToggle(e)} title={title}
          className={`inline-flex h-9 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold ${btnClass} ${busy ? 'opacity-70' : ''}`}>
          {checked && <VolIcon n="check" size={15} />}<span className="truncate">{btnText}</span>
        </button>
        {!(low || closed) && <span className="shrink-0 text-[12px] text-vol-muted">{seats}</span>}
      </div>
    </article>
  );
}
