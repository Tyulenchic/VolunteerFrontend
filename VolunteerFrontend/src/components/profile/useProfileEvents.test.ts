import { afterEach, describe, expect, it, vi } from 'vitest';
import { publicEventsApi } from '../../api/publicEvents';
import type { EventResponseDto } from '../../types/event';
import type { ProfileEventDto } from '../../types/user';
import { enrichEvents } from './useProfileEvents';

const card = { eventId: 'e1', title: 'Субботник', startsAt: '2026-12-20T10:00:00Z' } as ProfileEventDto;
const full = { id: 'e1', title: 'Субботник', startsAt: '2026-12-20T10:00:00Z', endsAt: '2026-12-20T12:00:00Z', location: 'Парк', category: 'Экология' } as unknown as EventResponseDto;

const httpError = (status: number) => Object.assign(new Error(`HTTP ${status}`), { isAxiosError: true, config: {}, response: { status, data: {}, headers: {} } });

afterEach(() => vi.restoreAllMocks());

describe('FE-10: мероприятия в профиле', () => {
  it('отказ 403 не запоминается: при следующем открытии запрос повторяется', async () => {
    const spy = vi.spyOn(publicEventsApi, 'getById').mockRejectedValueOnce(httpError(403)).mockResolvedValueOnce(full);

    const first = await enrichEvents([card]);
    expect(first[0].isAvailable).toBe(false);

    const second = await enrichEvents([card]);
    expect(spy).toHaveBeenCalledTimes(2);
    expect(second[0].location).toBe('Парк');
  });

  it('удачный ответ не остаётся в памяти до перезагрузки: новое открытие снова спрашивает сервер', async () => {
    const spy = vi.spyOn(publicEventsApi, 'getById').mockResolvedValue(full);
    await enrichEvents([card]);
    await enrichEvents([card]);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('повтор одного мероприятия внутри одного открытия — один запрос', async () => {
    const spy = vi.spyOn(publicEventsApi, 'getById').mockResolvedValue(full);
    await enrichEvents([card, { ...card }]);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
