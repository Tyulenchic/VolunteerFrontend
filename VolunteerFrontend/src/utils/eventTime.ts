/**
 * Завершить мероприятие можно только с момента его окончания — то же правило проверяет сервер.
 * Пока дата неизвестна или не разбирается, считаем, что мероприятие ещё идёт.
 */
export const hasEnded = (endsAt: string, now: number = Date.now()): boolean => new Date(endsAt).getTime() <= now;
