import { expect, test, type Page } from '@playwright/test';
import { apiBaseUrl, credentials, expectRendered, open, watch, type Role } from './support/prod';

// P-05. Кабинеты под тестовыми аккаунтами прода — только просмотр, никаких кнопок, меняющих данные.
// Включается, если заданы PROD_<РОЛЬ>_EMAIL и PROD_<РОЛЬ>_PASSWORD (секреты GitHub). Без них тесты пропускаются.
// Каждый прогон входит один раз на роль и в конце выходит (refresh-токен отзывается).

const SCREENS: Record<Role, string[]> = {
  volunteer: ['/profile', '/feed', '/notifications'],
  organizer: ['/profile', '/notifications', '/organizer', '/organizer/applications', '/organizer/participations',
    '/organizer/events', '/organizer/posts', '/organizer/videos', '/organizer/organizations'],
  admin: ['/admin', '/admin/users', '/admin/organizations', '/admin/moderation', '/admin/feedback', '/admin/content',
    '/admin/events', '/admin/news', '/admin/participations', '/admin/videos', '/admin/analytics', '/admin/audit-log',
    '/admin/system', '/admin/requests', '/admin/booklets'],
};

const DENIED: Record<Role, string[]> = {
  volunteer: ['/organizer', '/admin'],
  organizer: ['/admin'],
  admin: [],
};

for (const role of Object.keys(SCREENS) as Role[]) {
  test.describe(`P-05 кабинет: ${role}`, () => {
    test.describe.configure({ mode: 'serial' });
    const creds = credentials(role);
    test.skip(!creds, `нет PROD_${role.toUpperCase()}_EMAIL / _PASSWORD`);

    let page: Page;

    test.beforeAll(async ({ browser }) => {
      page = await browser.newPage();
      await open(page, '/login');
      await page.locator('#login-name').fill(creds!.email);
      await page.getByPlaceholder('••••••••').fill(creds!.password);
      const response = page.waitForResponse(r => r.url().includes('/api/auth/login') && r.request().method() === 'POST');
      await page.getByRole('button', { name: 'Войти' }).click();
      expect((await response).status(), `вход ${role}`).toBe(200);
      await expect(page).not.toHaveURL(/#\/login/);
    });

    test.afterAll(async () => {
      if (!page) return;
      const base = await apiBaseUrl();
      await page.evaluate(async base => {
        const refreshToken = localStorage.getItem('refreshToken');
        if (refreshToken) await fetch(`${base}/api/auth/logout`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken }) });
      }, base).catch(() => undefined);
      await page.context().close();
    });

    for (const route of SCREENS[role]) {
      test(`открывается ${route}`, async () => {
        const w = watch(page);
        await open(page, route);
        await expectRendered(page);
        await expect(page).not.toHaveURL(/#\/login/);
        await expect(page.getByText('Страница не найдена')).toHaveCount(0);
        w.expectClean(`${role} ${route}`);
      });
    }

    for (const route of DENIED[role]) {
      test(`закрыт ${route}`, async () => {
        await open(page, route);
        await page.waitForLoadState('networkidle');
        await expect(page).not.toHaveURL(new RegExp(`#${route.replace(/\//g, '\\/')}$`));
      });
    }
  });
}
