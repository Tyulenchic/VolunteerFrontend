import { describe, expect, it } from 'vitest';
import { hasEnded } from './eventTime';

describe('hasEnded', () => {
  const end = '2026-06-01T15:00:00Z';
  const at = (iso: string) => new Date(iso).getTime();

  it('is false until the end, even when the event has already started', () => {
    expect(hasEnded(end, at('2026-06-01T13:30:00Z'))).toBe(false);
    expect(hasEnded(end, at('2026-06-01T14:59:59Z'))).toBe(false);
  });

  it('is true from the moment of the end', () => {
    expect(hasEnded(end, at(end))).toBe(true);
    expect(hasEnded(end, at('2026-06-02T00:00:00Z'))).toBe(true);
  });

  it('treats an unreadable date as not ended', () => {
    expect(hasEnded('', at(end))).toBe(false);
  });
});
