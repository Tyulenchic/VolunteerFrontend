import { expect, request, type APIRequestContext, type Page } from '@playwright/test';

/** Адрес сайта, всегда с косой чертой в конце (сайт может жить в подпапке, как на GitHub Pages). */
export const SITE_URL = (process.env.PROD_URL ?? 'https://tyulenchic.github.io/VolunteerFrontend/').replace(/\/?$/, '/');

/** Несуществующий идентификатор для проверок «не найдено». */
export const NO_SUCH_ID = '00000000-0000-4000-8000-000000000000';

/** Открыть экран приложения (HashRouter): относительный адрес сохраняет подпапку сайта. */
export async function open(page: Page, route: string) {
  await page.goto(`./#${route}`);
}

let apiBase: Promise<string> | undefined;

/**
 * Базовый адрес API. Берётся из PROD_API_URL, а если его нет — из первого запроса главной страницы к /api/:
 * так тесты проверяют ровно тот API, в который ходит собранный сайт.
 */
export function apiBaseUrl(): Promise<string> {
  apiBase ??= (async () => {
    if (process.env.PROD_API_URL) return process.env.PROD_API_URL.replace(/\/+$/, '');
    const { chromium } = await import('@playwright/test');
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      const first = page.waitForRequest(r => new URL(r.url()).pathname.includes('/api/'), { timeout: 30_000 });
      await page.goto(SITE_URL);
      const url = new URL((await first).url());
      return url.origin + url.pathname.slice(0, url.pathname.indexOf('/api/'));
    } finally {
      await browser.close();
    }
  })();
  return apiBase;
}

/** Клиент API без авторизации (гость). */
export async function guestApi(): Promise<APIRequestContext> {
  return request.newContext({ baseURL: await apiBaseUrl(), extraHTTPHeaders: { Accept: 'application/json' } });
}

/** Элементы списка: API отдаёт либо массив, либо { items, ... }. */
export function itemsOf<T = Record<string, unknown>>(body: unknown): T[] {
  if (Array.isArray(body)) return body as T[];
  if (body && typeof body === 'object' && Array.isArray((body as { items?: unknown }).items)) return (body as { items: T[] }).items;
  throw new Error(`ожидался список, пришло: ${JSON.stringify(body).slice(0, 200)}`);
}

/**
 * Следит за страницей: необработанные JS-ошибки и ответы API 5xx. Ошибки сторонних встраиваний (YouTube, Instagram)
 * сюда не попадают: pageerror — это только ошибки самого приложения.
 */
export function watch(page: Page) {
  const jsErrors: string[] = [];
  const serverErrors: string[] = [];
  page.on('pageerror', e => jsErrors.push(e.message));
  page.on('response', r => { if (r.url().includes('/api/') && r.status() >= 500) serverErrors.push(`${r.status()} ${r.request().method()} ${r.url()}`); });
  return {
    jsErrors,
    serverErrors,
    expectClean(where: string) {
      expect(serverErrors, `ответы API 5xx: ${where}`).toEqual([]);
      expect(jsErrors, `JS-ошибки: ${where}`).toEqual([]);
    },
  };
}

/** Экран отрисован: корень не пуст и не висит заглушка «Загрузка». */
export async function expectRendered(page: Page) {
  await expect(page.locator('#root')).not.toBeEmpty();
  await page.waitForLoadState('networkidle');
}

/** Тестовые аккаунты прода — необязательны. Без них проверяется только гостевая часть. */
export type Role = 'volunteer' | 'organizer' | 'admin';
export function credentials(role: Role): { email: string; password: string } | undefined {
  const email = process.env[`PROD_${role.toUpperCase()}_EMAIL`];
  const password = process.env[`PROD_${role.toUpperCase()}_PASSWORD`];
  return email && password ? { email, password } : undefined;
}
