import { expect, test, type Page } from '@playwright/test';
import { runId } from './support/env';
import { apiFrom, closeRolePages, pageAs } from './support/roles';

// Реестр FE-1 / FE-2: сайт под боевой политикой CSP.
// Боевой .htaccess с CSP лежит только в локальной копии деплоя (в GitHub его нет, см. PROC-6), поэтому политика
// задаётся переменной E2E_DEPLOY_CSP. По умолчанию — строгая политика из реестра и из SecurityHeadersListener::CSP_STRICT:
// script-src 'self', media-src и frame-src не заданы (значит, только 'self').
// Политика добавляется к ответу на HTML-документ на сетевом уровне (page.route); всё остальное — настоящий сайт и API.
// Прогон нужен на собранном сайте (vite build + vite preview, E2E_BASE_URL): dev-сервер Vite сам вставляет inline-скрипты.
// Ожидание: ни одного нарушения CSP. Нарушение = браузер что-то заблокировал, пользователь видит поломку.

const DEPLOY_CSP = process.env.E2E_DEPLOY_CSP
  ?? "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self';";

type Violation = { directive: string; blocked: string };

async function underDeployCsp(page: Page): Promise<() => Promise<Violation[]>> {
  await page.addInitScript(() => {
    const store: { directive: string; blocked: string }[] = [];
    (window as unknown as { __csp: typeof store }).__csp = store;
    document.addEventListener('securitypolicyviolation', e => store.push({ directive: e.effectiveDirective, blocked: e.blockedURI || 'inline' }));
  });
  await page.route('**/*', async route => {
    // Только документ самого сайта; встроенные плееры (iframe) идут как есть.
    if (route.request().resourceType() !== 'document' || route.request().frame().parentFrame() !== null) return route.continue();
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': DEPLOY_CSP } });
  });
  return () => page.evaluate(() => (window as unknown as { __csp: { directive: string; blocked: string }[] }).__csp);
}

test.afterEach(async () => { await closeRolePages(); });

test('FE-1. Главная, афиша и новости под боевой CSP: браузер ничего не блокирует (скрипты, стили, шрифты иконок)', { tag: '@known-bug' }, async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  const violations = await underDeployCsp(page);

  for (const path of ['/#/', '/#/events', '/#/news']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
  }

  expect(await violations(), 'заблокированные ресурсы под боевой CSP').toEqual([]);
});

test('FE-2. Видео: mp4 с чужого домена и ролик YouTube открываются под боевой CSP', { tag: '@known-bug' }, async ({ page, browser }) => {
  const admin = await pageAs(browser, 'admin');
  const tag = runId();
  const mp4 = { title: `E2E mp4 ${tag}`, url: `https://media.example.org/e2e-${tag}.mp4`, sortOrder: 0 };
  const youtube = { title: `E2E YouTube ${tag}`, url: `https://www.youtube.com/watch?v=${tag.slice(-11).padStart(11, 'a')}`, sortOrder: 0 };
  for (const link of [mp4, youtube]) {
    const created = await apiFrom(admin, 'POST', '/api/video-links', link);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
  }
  const violations = await underDeployCsp(page);

  await page.goto('/#/videos');
  for (const link of [mp4, youtube]) {
    await page.getByRole('button', { name: `Смотреть видео: ${link.title}` }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.waitForTimeout(1_000);
    await page.keyboard.press('Escape');
  }

  const blocked = (await violations()).filter(v => v.directive === 'media-src' || v.directive === 'frame-src');
  expect(blocked, 'плеер заблокирован политикой CSP').toEqual([]);
});
