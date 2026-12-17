import { expect, test } from '@playwright/test';
import { expectRendered, guestApi, itemsOf, open, watch } from './support/prod';

// P-04. Ключевые действия гостя, которые ничего не пишут на сервер: поиск, переходы, формы без отправки.

test('P-04.1 поиск мероприятий без результатов @mobile', async ({ page }) => {
  await open(page, '/events');
  await expectRendered(page);
  await page.locator('#event-search').fill('zzqx-такого-мероприятия-нет');
  await expect(page.getByText(/Ничего не найдено|Пока нет предстоящих мероприятий/).first()).toBeVisible();
});

test('P-04.2 поиск находит живое мероприятие', async ({ page }) => {
  const api = await guestApi();
  const events = itemsOf<{ id: string; title: string }>(await (await api.get('/api/events/actual')).json());
  test.skip(events.length === 0, 'на проде нет опубликованных мероприятий');
  await open(page, '/events');
  await expectRendered(page);
  const visible = page.locator('[id^="ev-"]');
  test.skip((await visible.count()) === 0, 'в афише нет предстоящих мероприятий');
  const firstId = (await visible.first().getAttribute('id'))!.slice(3);
  const ev = events.find(e => e.id === firstId) ?? (await (await api.get(`/api/events/${firstId}`)).json());
  await page.locator('#event-search').fill(ev.title);
  await expect(page.locator(`#ev-${firstId}`)).toBeVisible();
});

test('P-04.3 поиск организации без результатов', async ({ page }) => {
  await open(page, '/organizations');
  await page.getByPlaceholder('Поиск организации...').fill('zzqx-такой-организации-нет');
  await expect(page.getByText('Ничего не найдено')).toBeVisible();
});

test('P-04.4 гость на странице мероприятия: «Подать заявку» ведёт на вход', async ({ page }) => {
  const api = await guestApi();
  const events = itemsOf<{ id: string }>(await (await api.get('/api/events/actual')).json());
  test.skip(events.length === 0, 'на проде нет опубликованных мероприятий');
  await open(page, `/events/${events[0].id}`);
  await expectRendered(page);
  const apply = page.getByRole('button', { name: 'Подать заявку' });
  test.skip((await apply.count()) === 0, 'на этом мероприятии подача закрыта');
  await apply.first().click();
  const dialog = page.getByRole('dialog');
  if (await dialog.count()) {
    const box = dialog.getByRole('checkbox');
    if (await box.count()) await box.first().check();
    await dialog.getByRole('button', { name: 'Подать заявку' }).click();
  }
  await expect(page).toHaveURL(/#\/login/);
});

test('P-04.5 форма входа: неверный пароль показывает ошибку @mobile', async ({ page }) => {
  const w = watch(page);
  await open(page, '/login');
  await page.locator('#login-name').fill(`prod-smoke-ui-${Date.now()}@example.invalid`);
  await page.getByPlaceholder('••••••••').fill('WrongPassword-123');
  await page.getByRole('button', { name: 'Войти' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page).toHaveURL(/#\/login/);
  w.expectClean('/login');
});

test('P-04.6 форма регистрации проверяет поля до отправки', async ({ page }) => {
  await open(page, '/register');
  await expectRendered(page);
  await expect(page.getByPlaceholder('your@email.com')).toBeVisible();
  // Пустую форму браузер не отправит (required): адрес не меняется, запросов регистрации нет.
  let registered = false;
  page.on('request', r => { if (r.url().includes('/api/auth/register')) registered = true; });
  await page.getByRole('button', { name: /Зарегистрироваться|Создать/ }).first().click();
  await expect(page).toHaveURL(/#\/register/);
  expect(registered).toBe(false);
});

test('P-04.7 меню: переходы с главной работают', async ({ page }) => {
  const w = watch(page);
  await open(page, '/');
  await expectRendered(page);
  for (const [name, url] of [['Мероприятия', /#\/events/], ['Новости', /#\/news/], ['Организации', /#\/organizations/]] as const) {
    const link = page.getByRole('link', { name, exact: true }).first();
    if (!(await link.isVisible())) continue;
    await link.click();
    await expect(page).toHaveURL(url);
    await open(page, '/');
  }
  w.expectClean('переходы по меню');
});
