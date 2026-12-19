import { expect, test } from '@playwright/test';
import { waitForApi } from './support/auth';
import { closeDb } from './support/db';
import { createEvent } from './support/data';
import { closeRolePages, pageAs } from './support/roles';

// Сбои сервера и большой объём данных. Тесты описывают то, что ДОЛЖЕН видеть пользователь,
// и не подстраиваются под текущий код: если тест красный, это баг приложения, а не теста.
// Тесты на ещё не исправленные баги (@known-bug: F-01, F-02, FE-3/V-01) лежат в PR known-bugs (PROC-5); здесь — контрольные.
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
