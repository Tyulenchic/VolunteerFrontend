import type { Browser, BrowserContext, BrowserContextOptions, Page } from '@playwright/test';
import { storageStatePath, type Role } from './env';

// Страницы под разными ролями в отдельных контекстах браузера.
// Приложение само обновляет истёкший access-токен, а refresh-токен при этом меняется (ротация). Поэтому при закрытии
// контекста его состояние записывается обратно в e2e/.auth/<role>.json: иначе следующий прогон предъявил бы
// старый refresh-токен, и сервер счёл бы это кражей и завершил все сессии пользователя.

const open: { ctx: BrowserContext; role?: Role }[] = [];

export async function pageWith(browser: Browser, storageState: BrowserContextOptions['storageState'], role?: Role): Promise<Page> {
  const ctx = await browser.newContext({ storageState });
  open.push({ ctx, role });
  return ctx.newPage();
}

export const pageAs = (browser: Browser, role: Role) => pageWith(browser, storageStatePath(role), role);

export async function closeRolePages(): Promise<void> {
  for (const { ctx, role } of open.splice(0)) {
    if (role) await ctx.storageState({ path: storageStatePath(role) });
    await ctx.close();
  }
}

/** Запрос к API от имени пользователя страницы, с его текущим access-токеном. Возвращает статус и тело. */
export async function apiFrom<T = unknown>(page: Page, method: string, path: string, body?: unknown): Promise<{ status: number; body: T }> {
  if (page.url() === 'about:blank') await page.goto('/#/');
  // Запрос, требующий авторизации, заставляет приложение обновить истёкший access-токен до нашего вызова.
  await page.waitForLoadState('networkidle');
  return page.evaluate(async ({ method, path, body }) => {
    const token = localStorage.getItem('accessToken');
    const r = await fetch(path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await r.text();
    let parsed: unknown = text;
    try { parsed = JSON.parse(text); } catch { /* не JSON */ }
    return { status: r.status, body: parsed as T };
  }, { method, path, body });
}
