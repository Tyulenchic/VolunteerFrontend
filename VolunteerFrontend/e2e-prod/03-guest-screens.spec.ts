import { expect, test } from '@playwright/test';
import { NO_SUCH_ID, expectRendered, guestApi, itemsOf, open, watch } from './support/prod';

// P-03. Все публичные экраны глазами гостя: отрисовались, API не ответил 5xx, в браузере нет JS-ошибок.
// Карточки берутся из настоящих данных прода (первый элемент каждого списка).

const STATIC = ['/', '/events', '/news', '/organizations', '/organizations-feed', '/videos', '/organizers', '/volunteers',
  '/about', '/faq', '/rules', '/privacy', '/login', '/register', '/forgot-password', '/resend-confirmation'];
const MOBILE = new Set(['/', '/events', '/news', '/organizations', '/login']);

for (const route of STATIC) {
  test(`P-03.1 открывается ${route}${MOBILE.has(route) ? ' @mobile' : ''}`, async ({ page }) => {
    const w = watch(page);
    await open(page, route);
    await expectRendered(page);
    await expect(page.getByText('Страница не найдена')).toHaveCount(0);
    w.expectClean(route);
  });
}

const DETAIL_PAGES: { name: string; list: string; route: (id: string) => string }[] = [
  { name: 'мероприятие', list: '/api/events/actual', route: id => `/events/${id}` },
  { name: 'новость', list: '/api/news', route: id => `/news/${id}` },
  { name: 'организация', list: '/api/organizations', route: id => `/organizations/${id}` },
  { name: 'профиль волонтёра', list: '/api/users/volunteers', route: id => `/users/${id}` },
];

for (const { name, list, route } of DETAIL_PAGES) {
  test(`P-03.2 открывается ${name} из живых данных`, async ({ page }) => {
    const api = await guestApi();
    const items = itemsOf<{ id: string }>(await (await api.get(list)).json());
    test.skip(items.length === 0, `на проде нет данных: ${list}`);
    const w = watch(page);
    await open(page, route(items[0].id));
    await expectRendered(page);
    await expect(page.getByText(/не найден|не найдена|Страница не найдена/)).toHaveCount(0);
    w.expectClean(route(items[0].id));
  });
}

const NOT_FOUND: [string, string][] = [
  [`/events/${NO_SUCH_ID}`, 'Мероприятие не найдено'],
  [`/news/${NO_SUCH_ID}`, 'Новость не найдена'],
  [`/organizations/${NO_SUCH_ID}`, 'Организация не найдена'],
  [`/users/${NO_SUCH_ID}`, 'Пользователь не найден'],
  ['/no-such-page-prod-smoke', 'Страница не найдена'],
];

for (const [route, text] of NOT_FOUND) {
  test(`P-03.3 «${text}» для ${route}`, async ({ page }) => {
    const w = watch(page);
    await open(page, route);
    await expect(page.getByText(text).first()).toBeVisible();
    w.expectClean(route);
  });
}

for (const route of ['/profile', '/feed', '/notifications', '/organizer', '/organizer/events', '/admin', '/admin/users']) {
  test(`P-03.4 гостя с ${route} отправляет на вход`, async ({ page }) => {
    await open(page, route);
    await expect(page).toHaveURL(/#\/login/);
  });
}

test('P-03.5 старая ссылка /events-past ведёт на /videos', async ({ page }) => {
  await open(page, '/events-past');
  await expect(page).toHaveURL(/#\/videos/);
});
