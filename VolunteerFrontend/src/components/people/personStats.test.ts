import { describe, expect, it } from 'vitest';
import { personStats } from './personStats';
import { ACHIEVEMENTS, earnedAchievements } from '../profile/achievements';
import type { ProfileEventDto, PublicUserDto } from '../../types/user';

const event = (id: string, category: string | null = null): ProfileEventDto => ({
  eventId: id, title: `Мероприятие ${id}`, startsAt: '2026-06-02T10:00:00Z', category,
});

const user = (over: Partial<PublicUserDto> = {}): PublicUserDto => ({
  id: 'u1', role: 'Volunteer', createdAt: '2026-01-01T00:00:00Z', firstName: 'Анна', lastName: 'Петрова', middleName: null,
  birthYear: null, city: null, bookNumber: null, bio: null, socialLinks: [], avatarUrl: null, events: [], phoneNumber: null,
  organizations: [], ...over,
});

describe('personStats', () => {
  it('counts events, organizations and the achievements of the profile tab', () => {
    const events = [event('1', 'Ecological'), event('2', 'Patriotic'), event('3', 'Social')];
    const orgs = [{ id: 'o1', name: 'Зелёный город', logoUrl: null, logoThumbnailUrl: null, logoCrop: null }];
    const stats = personStats(user({ events, organizations: orgs }));

    expect(stats.events).toBe(3);
    expect(stats.orgs).toBe(1);
    // первый шаг, в команде, друг природы, хранитель памяти, мастер на все руки
    expect(stats.achievements).toBe(5);
    expect(stats.achievements).toBe(earnedAchievements({ events, orgs }));
  });

  it('shows nothing the person hid and nothing of a closed profile', () => {
    expect(personStats(user({ events: null, organizations: null }))).toEqual({ events: null, orgs: null, achievements: null });
    expect(personStats(user({ isClosed: true, events: [event('1')] }))).toEqual({ events: null, orgs: null, achievements: null });
  });

  it('counts achievements from events even when organizations are hidden', () => {
    expect(personStats(user({ events: [event('1')], organizations: null }))).toEqual({ events: 1, orgs: null, achievements: 1 });
  });
});

describe('achievements', () => {
  it('no longer depend on volunteer hours', () => {
    expect(ACHIEVEMENTS.map(a => a.key)).not.toContain('hours');
    const twenty = ACHIEVEMENTS.find(a => a.key === 'twenty');
    expect(twenty?.progress({ events: Array.from({ length: 20 }, (_, i) => event(String(i))), orgs: [] })).toEqual({ value: 20, goal: 20 });
  });
});
