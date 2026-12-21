import { expect, test } from '@playwright/test';
import { waitForApi } from './support/auth';
import { closeDb, query } from './support/db';
import { createEvent, type Ev } from './support/data';
import { runId } from './support/env';
import { apiFrom, closeRolePages, pageAs } from './support/roles';
import { resetLimits } from './support/api';

// Сбои сервера и большой объём данных. Тесты описывают то, что ДОЛЖЕН видеть пользователь,
// и не подстраиваются под текущий код: если тест красный, это баг приложения, а не теста.
// Тесты на ещё не исправленные баги (@known-bug: F-01, F-02) лежат в PR known-bugs (PROC-5); здесь — контрольные и FE-3 / V-01 (исправлен: афиша грузится целиком).
//
// Остальное — настоящий PHP API и MySQL.

test.afterEach(async () => { await closeRolePages(); });
test.afterAll(async () => { await closeDb(); });

test.describe('Контроль без сбоя', () => {
  test('F-01к. Контроль: без сбоя «Новости» открываются без сообщения об ошибке', async ({ page }) => {
    const ok = waitForApi(page, 'GET', /\/api\/news\/actual$/);
    await page.goto('/#/news');
    expect((await ok).status()).toBe(200);
    await expect(page.getByRole('main')).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expect(page.getByText(/Не удалось загрузить/)).toHaveCount(0);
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

  test(`FE-3 / V-01. ${COUNT} опубликованных мероприятий: 101-е и все остальные доступны на /events, самое раннее находится поиском`, async ({ browser, page }) => {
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
