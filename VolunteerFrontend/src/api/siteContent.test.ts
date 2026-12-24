import { describe, expect, it } from 'vitest';
import { siteContentConflict } from './siteContent';

const fail = (status: number, data: unknown) => ({ response: { status, data } });

describe('siteContentConflict', () => {
  it('409 SiteContentLocked: отдаёт занятость с полями API (editorName, isMe, expiresInSeconds)', () => {
    const c = siteContentConflict(fail(409, { code: 'SiteContentLocked', lock: { editorName: 'Мария Иванова', isMe: false, expiresInSeconds: 120 } }));
    expect(c).toEqual({ code: 'SiteContentLocked', lock: { editorName: 'Мария Иванова', isMe: false, expiresInSeconds: 120 }, current: null });
  });

  it('409 SiteContentChanged: отдаёт текущий текст, версию и автора', () => {
    const current = { value: 'Чужой', version: 'abc', updatedAt: '2026-12-23T09:00:00Z', updatedByName: null };
    expect(siteContentConflict(fail(409, { code: 'SiteContentChanged', current }))).toEqual({ code: 'SiteContentChanged', lock: null, current });
  });

  it('409 SiteContentLockLost без блокировки: lock = null', () => {
    expect(siteContentConflict(fail(409, { code: 'SiteContentLockLost', lock: null }))).toEqual({ code: 'SiteContentLockLost', lock: null, current: null });
  });

  it('чужой код или не 409 — не конфликт блокировки', () => {
    expect(siteContentConflict(fail(409, { code: 'DbUpdateConcurrency' }))).toBeNull();
    expect(siteContentConflict(fail(500, { code: 'SiteContentLocked' }))).toBeNull();
    expect(siteContentConflict(new Error('network'))).toBeNull();
    expect(siteContentConflict(undefined)).toBeNull();
  });
});
