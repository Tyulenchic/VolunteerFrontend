import { expect, test } from '@playwright/test';
import { NO_SUCH_ID, guestApi, itemsOf } from './support/prod';

// P-02. Публичный API глазами гостя: списки отвечают, карточки открываются, закрытое закрыто,
// ошибки не раскрывают внутренности сервера. Только GET и один заведомо неудачный вход.

const PUBLIC_LISTS = [
  '/api/events/actual',
  '/api/events/completed',
  '/api/news',
  '/api/news/actual',
  '/api/organizations',
  '/api/organizations/posts/feed',
  '/api/users/volunteers',
  '/api/users/organizers',
  '/api/video-links',
];

for (const path of PUBLIC_LISTS) {
  test(`P-02.1 список ${path} отвечает 200 JSON`, async () => {
    const api = await guestApi();
    const r = await api.get(path);
    expect(r.status()).toBe(200);
    expect(r.headers()['content-type']).toContain('application/json');
    itemsOf(await r.json());
  });
}

test('P-02.2 справочники: города и тексты сайта', async () => {
  const api = await guestApi();
  expect((await api.get('/api/users/cities')).status()).toBe(200);
  expect((await api.get('/api/site-content')).status()).toBe(200);
});

const DETAILS: { list: string; detail: (id: string) => string }[] = [
  { list: '/api/events/actual', detail: id => `/api/events/${id}` },
  { list: '/api/news', detail: id => `/api/news/${id}` },
  { list: '/api/organizations', detail: id => `/api/organizations/${id}` },
  { list: '/api/users/volunteers', detail: id => `/api/users/${id}` },
  { list: '/api/video-links', detail: id => `/api/video-links/${id}` },
];

for (const { list, detail } of DETAILS) {
  test(`P-02.3 карточка из ${list} открывается`, async () => {
    const api = await guestApi();
    const items = itemsOf<{ id: string }>(await (await api.get(list)).json());
    test.skip(items.length === 0, `список ${list} пуст`);
    const r = await api.get(detail(items[0].id));
    expect(r.status(), detail(items[0].id)).toBe(200);
    expect((await r.json()).id).toBe(items[0].id);
  });
}

test('P-02.4 картинки мероприятий отдаются', async () => {
  const api = await guestApi();
  const events = itemsOf<{ imageUrl?: string | null }>(await (await api.get('/api/events/actual')).json());
  const withImage = events.find(e => e.imageUrl);
  test.skip(!withImage, 'нет мероприятий с картинкой');
  const r = await api.get(withImage!.imageUrl!);
  expect(r.status(), withImage!.imageUrl!).toBe(200);
  expect(r.headers()['content-type']).toMatch(/^image\//);
});

for (const path of [`/api/events/${NO_SUCH_ID}`, `/api/news/${NO_SUCH_ID}`, `/api/organizations/${NO_SUCH_ID}`, `/api/users/${NO_SUCH_ID}`]) {
  test(`P-02.5 несуществующее ${path.split('/')[2]} — 404 с понятной ошибкой`, async () => {
    const api = await guestApi();
    const r = await api.get(path);
    expect(r.status()).toBe(404);
    const body = await r.json();
    expect(typeof body.error).toBe('string');
  });
}

const PROTECTED = ['/api/users/me', '/api/notifications', '/api/auth/sessions', '/api/events', '/api/feedback',
  '/api/organizer/participations', '/api/admin/moderation/reports', '/api/organizations/mine/applications'];

for (const path of PROTECTED) {
  test(`P-02.6 без входа закрыт ${path}`, async () => {
    const api = await guestApi();
    const r = await api.get(path);
    expect(r.status()).toBe(401);
  });
}

test('P-02.7 поддельный токен не принимается', async () => {
  const api = await guestApi();
  const fake = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIiwicm9sZSI6IkFkbWluIn0.invalid-signature';
  const r = await api.get('/api/users/me', { headers: { Authorization: `Bearer ${fake}` } });
  expect(r.status()).toBe(401);
});

test('P-02.8 cron без токена не виден', async () => {
  const api = await guestApi();
  expect((await api.get('/api/internal/cron')).status()).toBe(404);
});

test('P-02.9 ошибки не раскрывают устройство сервера (режим отладки выключен)', async () => {
  const api = await guestApi();
  for (const path of [`/api/events/${NO_SUCH_ID}`, '/api/no-such-endpoint', '/api/events/not-a-guid']) {
    const r = await api.get(path);
    const text = await r.text();
    expect(r.status(), path).toBeLessThan(500);
    expect(text, path).not.toMatch(/Symfony\\|Doctrine\\|Stack trace|\.php(?:\s|:|")|#\d+ \//);
  }
});

test('P-02.10 вход с неверными данными — 401, без подробностей', async () => {
  const api = await guestApi();
  const r = await api.post('/api/auth/login', { data: { email: `prod-smoke-${Date.now()}@example.invalid`, password: 'WrongPassword-123' } });
  // Один неудачный вход за прогон: лимит — 5 с одного IP за 15 минут.
  expect([400, 401]).toContain(r.status());
  const body = await r.json();
  expect(JSON.stringify(body)).not.toMatch(/accessToken|refreshToken/);
});

test('P-02.11 публичные списки кэшируются (ETag → 304)', async () => {
  const api = await guestApi();
  const first = await api.get('/api/events/actual');
  const etag = first.headers()['etag'];
  test.skip(!etag, 'ETag не отдаётся (может срезать хостинг)');
  const second = await api.get('/api/events/actual', { headers: { 'If-None-Match': etag } });
  expect(second.status()).toBe(304);
});
