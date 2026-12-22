import { expect, test, type Page } from '@playwright/test';
import { storageStatePath, type Role } from './support/env';

// N-01. Обход всех экранов из раздела 2 документа под каждой ролью:
// страница отрисовалась, API не ответил 5xx, в браузере нет необработанных JS-ошибок, чужая зона недоступна.

const ORG = 'e2e00000-0000-4000-8000-0000000000a1';
const USER = 'e2e00000-0000-4000-8000-000000000004';

const PUBLIC = ['/', '/events', '/news', '/organizations', `/organizations/${ORG}`, '/organizations-feed', '/videos',
  '/organizers', '/volunteers', `/users/${USER}`, '/about', '/faq', '/rules', '/privacy', '/resend-confirmation'];
const AUTHED = ['/profile', '/feed', '/notifications'];
const ORGANIZER = ['/organizer', '/organizer/applications', '/organizer/participations', '/organizer/events',
  '/organizer/posts', '/organizer/videos', '/organizer/organizations', `/organizer/organizations/${ORG}`];
const ADMIN = ['/admin', '/admin/users', '/admin/organizations', '/admin/moderation', '/admin/feedback', '/admin/content',
  '/admin/events', '/admin/news', '/admin/participations', '/admin/videos', '/admin/analytics', '/admin/audit-log',
  '/admin/database', '/admin/system', '/admin/requests', '/admin/booklets'];

async function visit(page: Page, route: string) {
  const serverErrors: string[] = [];
  const jsErrors: string[] = [];
  page.on('response', r => { if (r.url().includes('/api/') && r.status() >= 500) serverErrors.push(`${r.status()} ${r.url()}`); });
  page.on('pageerror', e => jsErrors.push(e.message));
  await page.goto(`/#${route}`);
  await page.waitForLoadState('networkidle');
  await expect(page.locator('#root')).not.toBeEmpty();
  expect(serverErrors, `ответы 5xx на ${route}`).toEqual([]);
  expect(jsErrors, `JS-ошибки на ${route}`).toEqual([]);
}

const matrix: { role: Role | 'guest'; allowed: string[]; denied: string[] }[] = [
  { role: 'guest', allowed: [...PUBLIC, '/login', '/register', '/forgot-password'], denied: [...AUTHED, ...ORGANIZER.slice(0, 2), '/admin'] },
  { role: 'volunteer', allowed: [...PUBLIC, ...AUTHED], denied: ['/organizer', '/admin'] },
  { role: 'organizer', allowed: [...AUTHED, ...ORGANIZER], denied: ['/admin'] },
  { role: 'admin', allowed: [...AUTHED, ...ADMIN, '/organizer'], denied: [] },
];
// Роль в названии теста: Testomat.io склеивает тесты с одинаковым названием в одном файле (без учёта describe).

for (const { role, allowed, denied } of matrix) {
  test.describe(`Экраны: ${role}`, () => {
    if (role !== 'guest') test.use({ storageState: storageStatePath(role) });

    for (const route of allowed) {
      test(`${role}: открывается ${route}`, async ({ page }) => {
        await visit(page, route);
        if (!['/login', '/register', '/forgot-password'].includes(route)) await expect(page, 'не должно перебрасывать на вход').not.toHaveURL(/#\/login/);
      });
    }

    for (const route of denied) {
      test(`${role}: закрыт ${route}`, async ({ page }) => {
        await page.goto(`/#${route}`);
        await page.waitForLoadState('networkidle');
        await expect(page).not.toHaveURL(new RegExp(`#${route.replace(/\//g, '\\/')}$`));
      });
    }
  });
}
