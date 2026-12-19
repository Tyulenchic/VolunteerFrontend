import { expect, test, type Page, type Route } from '@playwright/test';
import { closeDb } from './support/db';
import { PASSWORD, USERS } from './support/env';
import { closeRolePages, pageAs } from './support/roles';

// Реестр TEST-6: сбои 500 / 403 / таймаут на ключевых экранах (дополняет 09-faults-and-volume).
// Сбои на «Новостях» и карточке мероприятия (Пр.22/Пр.23, @known-bug) лежат в PR known-bugs (PROC-5).
// Сбой подменяется только на сетевом уровне (page.route); всё остальное — настоящий PHP API и MySQL.
// Ожидание везде одно: пользователь видит, что данные НЕ загрузились, а не пустой список, «не найдено» или «неверный пароль».
// Тела ответов повторяют PHP ErrorBody ({error, code, traceId}).

test.afterEach(async () => { await closeRolePages(); });
test.afterAll(async () => { await closeDb(); });

type Fault = { name: string; apply: (route: Route) => Promise<void> };
const body = (status: number, error: string, code: string) => (route: Route) => route.fulfill({
  status, contentType: 'application/json', body: JSON.stringify({ error, code, traceId: 'e2e-fault-injection' }),
});
const FAULTS: Fault[] = [
  { name: '500', apply: body(500, 'Внутренняя ошибка сервера.', 'InternalServerError') },
  { name: '403', apply: body(403, 'Недостаточно прав для этого действия.', 'Forbidden') },
  // Соединение оборвано по таймауту (net::ERR_TIMED_OUT): ответа нет вовсе.
  { name: 'таймаут', apply: route => route.abort('timedout') },
];
const onlyGet = (fault: Fault) => (route: Route) => route.request().method() === 'GET' ? fault.apply(route) : route.continue();

async function settled(page: Page, outcome: RegExp) {
  await expect(page.getByText(outcome).first()).toBeVisible({ timeout: 15_000 });
}

for (const fault of FAULTS) {
  test.describe(`Сбой ${fault.name}`, () => {
    test(`TEST-6 / афиша: сбой ${fault.name} показан как ошибка загрузки, а не «нет мероприятий»`, async ({ page }) => {
      await page.route(/\/api\/events\/actual(\?|$)/, onlyGet(fault));
      await page.goto('/#/events');
      await settled(page, /Не удалось загрузить мероприятия|Пока нет предстоящих мероприятий|Ничего не найдено/);

      await expect(page.getByText('Пока нет предстоящих мероприятий'), 'сбой показан как пустая афиша').toHaveCount(0);
      await expect(page.getByText('Ничего не найдено')).toHaveCount(0);
      await expect(page.getByText('Не удалось загрузить мероприятия')).toBeVisible();
    });

    test(`TEST-6 / админка «Заявки»: сбой ${fault.name} показан как ошибка, а не «Нет заявок»`, async ({ browser }) => {
      const page = await pageAs(browser, 'admin');
      await page.route(/\/api\/admin\/participations(\?|$)/, onlyGet(fault));
      await page.goto('/#/admin/participations');
      await settled(page, /Не удалось загрузить заявки|Нет заявок|Заявки не найдены/);

      await expect(page.getByText(/Нет заявок|Заявки не найдены/), 'сбой показан как пустой список').toHaveCount(0);
      await expect(page.getByText('Не удалось загрузить заявки')).toBeVisible();
      await expect(page.getByRole('button', { name: /Повторить|Обновить/ }).first(), 'есть способ повторить').toBeVisible();
    });

    if (fault.name !== '403') {
      test(`TEST-6 / вход: сбой ${fault.name} не выдаётся за «неверный пароль», пользователь остаётся на форме`, async ({ page }) => {
        await page.route(/\/api\/auth\/login$/, fault.apply);
        await page.goto('/#/login');
        await page.locator('#login-name').fill(USERS.volunteer);
        await page.getByPlaceholder('••••••••').fill(PASSWORD);
        await page.getByRole('button', { name: 'Войти' }).click();
        await settled(page, /Неверн|Сервер временно недоступен|Не удалось подключиться|слишком долго не отвечает|ошибка/i);

        await expect(page.getByText(/Неверный email или пароль/), 'сбой сервера показан как неверный пароль').toHaveCount(0);
        await expect(page.getByText(/Сервер временно недоступен|Не удалось подключиться|слишком долго не отвечает/).first()).toBeVisible();
        await expect(page).toHaveURL(/#\/login/);
        await expect(page.getByRole('button', { name: 'Войти' }), 'форму можно отправить ещё раз').toBeEnabled();
      });
    }
  });
}
