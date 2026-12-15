import { expect, test } from '@playwright/test';
import { SITE_URL, apiBaseUrl, guestApi } from './support/prod';

// Локальная репетиция (localhost) идёт по HTTP: проверки HTTPS для неё пропускаются.
const isLocal = (url: string) => /^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(url);

// P-01. Сайт и API доступны, сборка цела, API отвечает сайту (CORS) и готов к работе.

test('P-01.1 сайт отвечает 200 по HTTPS и отдаёт приложение', async ({ request }) => {
  if (!isLocal(SITE_URL)) expect(SITE_URL.startsWith('https://'), 'боевой сайт должен работать по HTTPS').toBe(true);
  const r = await request.get(SITE_URL);
  expect(r.status()).toBe(200);
  expect(r.headers()['content-type']).toContain('text/html');
  const html = await r.text();
  expect(html).toContain('id="root"');
});

test('P-01.2 все скрипты и стили сборки загружаются', async ({ request }) => {
  const html = await (await request.get(SITE_URL)).text();
  const assets = [...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)].map(m => new URL(m[1], SITE_URL).toString());
  expect(assets.length, 'в index.html нет ссылок на сборку').toBeGreaterThan(0);
  for (const url of assets) {
    const r = await request.get(url);
    expect(r.status(), url).toBe(200);
  }
});

test('P-01.3 API работает по HTTPS', async () => {
  const base = await apiBaseUrl();
  test.skip(isLocal(base), 'локальная репетиция');
  expect(base).toMatch(/^https:\/\//);
});

test('P-01.4 API жив: /api/health', async () => {
  const api = await guestApi();
  const r = await api.get('/api/health');
  expect(r.status()).toBe(200);
});

test('P-01.5 API готов: база, кэш и настройки в порядке', async () => {
  const api = await guestApi();
  const r = await api.get('/api/health/ready');
  const body = await r.json();
  expect(r.status(), JSON.stringify(body)).toBe(200);
  for (const [check, state] of Object.entries(body.checks ?? {})) expect(state, `проверка ${check}`).toBe('ok');
});

test('P-01.6 API разрешает запросы с адреса сайта (CORS)', async () => {
  const origin = new URL(SITE_URL).origin;
  const api = await guestApi();
  if (new URL(await apiBaseUrl()).origin === origin) test.skip(true, 'API на том же домене, CORS не нужен');
  const preflight = await api.fetch('/api/users/me', {
    method: 'OPTIONS',
    headers: { Origin: origin, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization,content-type' },
  });
  expect(preflight.status(), 'preflight').toBeLessThan(300);
  expect(preflight.headers()['access-control-allow-origin']).toBe(origin);
  const get = await api.get('/api/events/actual', { headers: { Origin: origin } });
  expect(get.headers()['access-control-allow-origin']).toBe(origin);
});

test('P-01.7 API не пускает чужие сайты (CORS)', async () => {
  const api = await guestApi();
  const r = await api.get('/api/events/actual', { headers: { Origin: 'https://evil.example' } });
  expect(r.headers()['access-control-allow-origin'] ?? '').not.toBe('https://evil.example');
  expect(r.headers()['access-control-allow-origin'] ?? '').not.toBe('*');
});

test('P-01.8 главная открывается быстрее 10 секунд @mobile', async ({ page }) => {
  const started = Date.now();
  await page.goto('./#/');
  await expect(page.locator('#root')).not.toBeEmpty();
  await page.waitForLoadState('networkidle');
  expect(Date.now() - started, 'время загрузки главной, мс').toBeLessThan(10_000);
});
