import { useEffect, useState } from 'react';
import { publicEventsApi } from '../../api/publicEvents';
import type { EventResponseDto } from '../../types/event';
import type { ProfileEventDto } from '../../types/user';
import { classifyApiError } from '../../utils/apiError';

/**
 * Карточки мероприятий, уже загруженные на этой странице: повторный вход в профиль не ходит на сервер заново.
 * null — сервер ответил, что страницы нет (4xx); undefined — сбой связи или сервера, его не кэшируем.
 */
const cache = new Map<string, Promise<EventResponseDto | null | undefined>>();

function loadEvent(id: string) {
  let p = cache.get(id);
  if (!p) {
    p = publicEventsApi.getById(id).catch(err => {
      if (classifyApiError(err) === 'invalid') return null;
      cache.delete(id); // временный сбой: в следующий раз спросим сервер снова
      return undefined;
    });
    cache.set(id, p);
  }
  return p;
}

const needsDetails = (e: ProfileEventDto) => e.imageUrl === undefined || e.location === undefined || e.endsAt === undefined;

/** Дополняет мероприятия профиля фото, местом, категорией и временем окончания; новые — сверху. */
export async function enrichEvents(events: ProfileEventDto[]): Promise<ProfileEventDto[]> {
  const list = await Promise.all(events.map(async e => {
    if (!needsDetails(e)) return e;
    const d = await loadEvent(e.eventId);
    // Сбой связи или сервера: карточка остаётся как есть (со ссылкой), без дополнительных деталей.
    if (d === undefined) return e;
    // Страница мероприятия закрыта (убрано в архив): карточка остаётся, но без ссылки в никуда.
    if (!d) return { ...e, isAvailable: false };
    return {
      ...e,
      title: e.title || d.title,
      startsAt: e.startsAt || d.startsAt,
      endsAt: e.endsAt ?? d.endsAt,
      location: e.location ?? d.location,
      category: e.category ?? d.category,
      imageUrl: e.imageUrl ?? d.imageUrl,
      imageThumbnailUrl: e.imageThumbnailUrl ?? d.imageThumbnailUrl ?? null,
      imageCrop: e.imageCrop ?? d.imageCrop ?? null,
      imageTileCrop: e.imageTileCrop ?? d.imageTileCrop ?? null,
    } satisfies ProfileEventDto;
  }));
  return list.sort((a, b) => (b.startsAt || '').localeCompare(a.startsAt || ''));
}

/**
 * Лента профиля: мероприятия с подтверждённым участием, дополненные фото, местом и временем окончания.
 * Если сервер уже отдал эти поля в профиле, лишних запросов нет; если нет — карточка мероприятия
 * берётся из публичного API (по одному запросу на мероприятие, с кэшем).
 */
export function useProfileEvents(events: ProfileEventDto[] | null) {
  const [items, setItems] = useState<ProfileEventDto[] | null>(events);
  const [loading, setLoading] = useState(false);
  const key = events?.map(e => e.eventId).join(',') ?? null;

  /* eslint-disable react-hooks/set-state-in-effect -- список синхронизируется с пришедшим профилем, затем дополняется с сервера */
  useEffect(() => {
    if (!events) { setItems(null); return; }
    setItems(events);
    const missing = events.filter(needsDetails);
    if (missing.length === 0) return;
    let alive = true;
    setLoading(true);
    enrichEvents(events)
      .then(list => { if (alive) setItems(list); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- список меняется только вместе с набором id
  }, [key]);
  /* eslint-enable react-hooks/set-state-in-effect */

  return { items, loading };
}
