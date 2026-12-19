import { expect, test, type Page, type Route } from '@playwright/test';
import { waitForApi } from './support/auth';
import { closeDb, query } from './support/db';
import { createEvent, eventBody, type Ev } from './support/data';
import { runId } from './support/env';
import { apiFrom, closeRolePages, pageAs } from './support/roles';
import { resetLimits } from './support/api';

// Сбои сервера и большой объём данных. Тесты описывают то, что ДОЛЖЕН видеть пользователь,
// и не подстраиваются под текущий код: если тест красный, это баг приложения, а не теста.
// Те же ожидания на уровне компонентов — в Vitest-тестах PR 7 (NewsPage.failures, EventDetailPage.failures, EventsPage.volume).
//
// Сбой подменяется только на сетевом уровне (page.route), остальное — настоящий PHP API и MySQL.
// Тело ответа повторяет то, что PHP API отдаёт при необработанном исключении (ErrorBody, код 500).

test.afterEach(async () => { await closeRolePages(); });
test.afterAll(async () => { await closeDb(); });

const php500 = (route: Route) => route.fulfill({
  status: 500,
  contentType: 'application/json',
  body: JSON.stringify({ error: 'Внутренняя ошибка сервера.', code: 'InternalServerError', traceId: 'e2e-fault-injection' }),
});

/** Пока страница грузится, на экране нет ни данных, ни сообщения. Ждём, пока один из исходов появится. */
async function settled(page: Page, outcome: RegExp) {
  await expect(page.getByRole('main').getByText(outcome).first()).toBeVisible({ timeout: 10_000 });
}

test.describe('Сбой сервера (500)', () => {
  test('Пр.22 / F-01. «Новости»: ответ 500 показан как ошибка загрузки, а не как пустой поиск', { tag: '@known-bug' }, async ({ page }) => {
    await page.route(/\/api\/news\/actual(\?|$)/, php500);
    const failed = page.waitForResponse(r => /\/api\/news\/actual/.test(r.url()));
    await page.goto('/#/news');
    expect((await failed).status()).toBe(500);
    await settled(page, /Не удалось загрузить|Ничего не найдено/);

    await expect(page.getByText('Ничего не найдено'), 'сбой сервера показан как пустой результат поиска').toHaveCount(0);
    await expect(page.getByText(/Не удалось загрузить/).first()).toBeVisible();
  });

  test('F-01к. Контроль: без сбоя «Новости» открываются без сообщения об ошибке', async ({ page }) => {
    const ok = waitForApi(page, 'GET', /\/api\/news\/actual$/);
    await page.goto('/#/news');
    expect((await ok).status()).toBe(200);
    await expect(page.getByRole('main')).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expect(page.getByText(/Не удалось загрузить/)).toHaveCount(0);
  });

  test('Пр.23 / F-02. Карточка мероприятия: ответ 500 показан как ошибка загрузки, а не «Мероприятие не найдено»', { tag: '@known-bug' }, async ({ browser, page }) => {
    const ev = await createEvent(await pageAs(browser, 'organizer'), { publish: true });
    // Подменяется только GET самой карточки; остальные запросы страницы идут в настоящий API.
    await page.route(new RegExp(`/api/events/${ev.id}(\\?|$)`), (route, request) =>
      request.method() === 'GET' ? php500(route) : route.continue());
    const failed = page.waitForResponse(r => new RegExp(`/api/events/${ev.id}(\\?|$)`).test(r.url()));
    await page.goto(`/#/events/${ev.id}`);
    expect((await failed).status()).toBe(500);
    await settled(page, /Не удалось загрузить|Мероприятие не найдено/);

    await expect(page.getByText('Мероприятие не найдено'), 'сбой сервера показан как удалённое мероприятие').toHaveCount(0);
    await expect(page.getByText(/его удалили/)).toHaveCount(0);
    await expect(page.getByText(/Не удалось загрузить/).first()).toBeVisible();
  });

  test('F-02к. Контроль: без сбоя та же карточка показывает мероприятие', async ({ browser, page }) => {
    const ev = await createEvent(await pageAs(browser, 'organizer'), { publish: true });
    await page.goto(`/#/events/${ev.id}`);
    await expect(page.getByRole('heading', { name: ev.title })).toBeVisible();
    await expect(page.getByText('Мероприятие не найдено')).toHaveCount(0);
  });
});

test.describe('Объём данных', () => {
  const COUNT = 150;
  const prefix = `E2E объём ${runId()}`;
  const created: Ev[] = [];

  test.afterAll(async () => {
    // Уборка: опубликованное мероприятие API удалить не даёт, поэтому снимаем их с афиши напрямую в тестовой БД.
    await query(`UPDATE events SET status = 'Cancelled' WHERE title LIKE ?`, [`${prefix}%`]);
  });

  test(`FE-3 / V-01. ${COUNT} опубликованных мероприятий: 101-е и все остальные доступны на /events, самое раннее находится поиском`, { tag: '@known-bug' }, async ({ browser, page }) => {
    test.setTimeout(300_000);
    const organizer = await pageAs(browser, 'organizer');
    for (let i = 1; i <= COUNT; i++) {
      if (i % 25 === 0) await resetLimits();
      const title = `${prefix} №${String(i).padStart(3, '0')}`;
      created.push(await createEvent(organizer, { publish: true, title, startsInHours: 48 + i, endsInHours: 50 + i }));
    }
    // Порядок, в котором API отдаёт афишу (новые сверху). 101-е в этом порядке — первое, что не влезает в одну страницу API.
    const all: string[] = [];
    for (let skip = 0; ; skip += 100) {
      const res = await apiFrom<{ items: { id: string }[]; totalCount: number }>(organizer, 'GET', `/api/events/actual?skip=${skip}&take=100`);
      all.push(...res.body.items.map(e => e.id));
      if (all.length >= res.body.totalCount || res.body.items.length === 0) break;
    }
    expect(all.length).toBeGreaterThanOrEqual(COUNT);
    const hundredFirst = all[100];

    await page.goto('/#/events');
    await expect(page.locator(`#ev-${created[COUNT - 1].id}`)).toBeVisible();
    const shown = new Set(await page.locator('[id^="ev-"]').evaluateAll(els => els.map(e => e.id.slice(3))));

    const lost = created.filter(e => !shown.has(e.id)).map(e => e.title);
    expect.soft(shown.has(hundredFirst), `101-е мероприятие афиши (${hundredFirst}) не показано`).toBe(true);
    expect.soft(lost, `не показаны ${lost.length} из ${COUNT}: ${lost.slice(0, 3).join(', ')}…`).toEqual([]);

    // Самое раннее из созданных должно находиться поиском по точному названию.
    await page.locator('#event-search').fill(created[0].title);
    await expect.soft(page.getByText('Ничего не найдено'), 'поиск не находит опубликованное мероприятие').toHaveCount(0);
    await expect.soft(page.locator(`#ev-${created[0].id}`)).toBeVisible();
  });
});
