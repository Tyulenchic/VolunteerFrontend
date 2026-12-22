import { describe, it, expect } from 'vitest';
import { defaultEventId } from './CoordinationPage';
import type { CoordinationEvent } from '../../types/coordination';

const NOW = Date.parse('2026-12-07T12:00:00Z');

const ev = (id: string, status: string, startsAt: string, endsAt = startsAt): CoordinationEvent => ({
  id, status, startsAt, endsAt, title: id, organizationId: null, organizationName: null,
  participants: 0, teams: 0, tasks: 0, pendingReviews: 0, openNeeds: 0,
});

describe('координация: мероприятие по умолчанию', () => {
  it('берёт ближайшее опубликованное, а не первое в списке', () => {
    const list = [
      ev('draft', 'Draft', '2026-12-08T10:00:00Z'),
      ev('far', 'Published', '2027-03-01T10:00:00Z'),
      ev('near', 'Published', '2026-12-10T10:00:00Z'),
      ev('past', 'Published', '2026-11-01T10:00:00Z'),
    ];
    expect(defaultEventId(list, NOW)).toBe('near');
  });

  it('идущее сейчас считается ближайшим', () => {
    const list = [
      ev('next', 'Published', '2026-12-09T10:00:00Z'),
      ev('now', 'Published', '2026-12-07T09:00:00Z', '2026-12-07T18:00:00Z'),
    ];
    expect(defaultEventId(list, NOW)).toBe('now');
  });

  it('будущих нет — самое свежее опубликованное', () => {
    const list = [ev('old', 'Published', '2026-01-01T10:00:00Z'), ev('recent', 'Published', '2026-11-30T10:00:00Z')];
    expect(defaultEventId(list, NOW)).toBe('recent');
  });

  it('опубликованных нет — первое в списке; пустой список — null', () => {
    expect(defaultEventId([ev('a', 'Draft', '2026-12-10T10:00:00Z')], NOW)).toBe('a');
    expect(defaultEventId([], NOW)).toBeNull();
  });
});
