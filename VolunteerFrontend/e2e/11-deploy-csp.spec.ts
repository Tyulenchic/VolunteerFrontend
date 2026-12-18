import { expect, test, type Page } from '@playwright/test';
import { closeRolePages } from './support/roles';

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

test('FE-1. Главная, афиша и новости под боевой CSP: браузер ничего не блокирует (скрипты, стили, шрифты иконок)', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  const violations = await underDeployCsp(page);

  for (const path of ['/#/', '/#/events', '/#/news']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
  }

  expect(await violations(), 'заблокированные ресурсы под боевой CSP').toEqual([]);
});
