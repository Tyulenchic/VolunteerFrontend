import { expect, test } from '@playwright/test';
import { waitForApi } from './support/auth';
import { closeDb } from './support/db';
import { NO_SUCH_ID, ORG_ID, applyAndApprove, collectPageErrors, createEvent } from './support/data';
import { USERS } from './support/env';
import { apiFrom, closeRolePages, pageAs } from './support/roles';

// Раздел 7.2 документа: публичные страницы глазами гостя. S-P-01, 13, 16, 17 покрыты матрицей N-01 (02-screens).

test.afterEach(async () => { await closeRolePages(); });
test.afterAll(async () => { await closeDb(); });

test('S-P-02. Поиск находит опубликованное мероприятие', async ({ browser, page }) => {
  const ev = await createEvent(await pageAs(browser, 'organizer'), { publish: true });
  await page.goto('/#/events');
  await page.locator('#event-search').fill(ev.title);
  await expect(page.locator(`#ev-${ev.id}`)).toBeVisible();
});

test('S-P-03. Поиск без результатов и сброс фильтров', async ({ browser, page }) => {
  await createEvent(await pageAs(browser, 'organizer'), { publish: true });
  await page.goto('/#/events');
  await page.locator('#event-search').fill('zzqx-такого-мероприятия-нет');
  await expect(page.getByText('Ничего не найдено')).toBeVisible();
  await page.getByRole('button', { name: 'Сбросить фильтры' }).first().click();
  await expect(page.getByText('Ничего не найдено')).toHaveCount(0);
  await expect(page.locator('#event-search')).toHaveValue('');
});

test('S-P-04. Несуществующее мероприятие', async ({ page }) => {
  const errors = collectPageErrors(page);
  await page.goto(`/#/events/${NO_SUCH_ID}`);
  await expect(page.getByText('Мероприятие не найдено')).toBeVisible();
  expect(errors).toEqual([]);
});

test('S-P-05. Гость подаёт заявку: отправка на вход', async ({ browser, page }) => {
  const ev = await createEvent(await pageAs(browser, 'organizer'), { publish: true });
  await page.goto(`/#/events/${ev.id}`);
  await page.getByRole('button', { name: 'Подать заявку' }).click();
  const dialog = page.getByRole('dialog');
  const box = dialog.getByRole('checkbox');
  if (await box.count()) await box.check();
  await dialog.getByRole('button', { name: 'Подать заявку' }).click();
  await expect(page).toHaveURL(/#\/login/);
});

test('S-P-06. Все места заняты: кнопки подачи нет', async ({ browser, page }) => {
  const organizer = await pageAs(browser, 'organizer');
  const ev = await createEvent(organizer, { publish: true, max: 1 });
  await applyAndApprove(organizer, await pageAs(browser, 'volunteer'), USERS.volunteer, ev.id);
  await page.goto(`/#/events/${ev.id}`);
  await expect(page.getByText('Все места заняты').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Подать заявку' })).toHaveCount(0);
});

test('S-P-07. Чужой черновик по прямой ссылке не виден', async ({ browser, page }) => {
  const ev = await createEvent(await pageAs(browser, 'organizer'));
  const guest = await page.request.get(`/api/events/${ev.id}`);
  expect(guest.status()).toBe(404);
  const volunteer = await pageAs(browser, 'volunteer');
  expect((await apiFrom(volunteer, 'GET', `/api/events/${ev.id}`)).status).toBe(404);
  await page.goto(`/#/events/${ev.id}`);
  await expect(page.getByText('Мероприятие не найдено')).toBeVisible();
  await expect(page.getByText(ev.title)).toHaveCount(0);
});

test('S-P-08. Черновик новости не виден гостю', async ({ browser, page }) => {
  const admin = await pageAs(browser, 'admin');
  const title = `E2E черновик новости ${Date.now()}`;
  const news = await apiFrom<{ id: string }>(admin, 'POST', '/api/news', { title, content: 'Текст черновика новости для автотеста.', summary: 'Кратко' });
  expect(news.status, JSON.stringify(news.body)).toBe(201);
  expect((await page.request.get(`/api/news/${news.body.id}`)).status()).toBe(404);
  await page.goto('/#/news');
  await expect(page.getByRole('main')).toBeVisible();
  await expect(page.getByText(title)).toHaveCount(0);
  await page.goto(`/#/news/${news.body.id}`);
  await expect(page.getByText('Новость не найдена')).toBeVisible();
});

test('S-P-09. Несуществующая новость', async ({ page }) => {
  await page.goto(`/#/news/${NO_SUCH_ID}`);
  await expect(page.getByText('Новость не найдена')).toBeVisible();
});

test('S-P-10. Поиск организации без результатов', async ({ page }) => {
  await page.goto('/#/organizations');
  await page.getByPlaceholder('Поиск организации...').fill('zzqx-такой-организации-нет');
  await expect(page.getByText('Ничего не найдено')).toBeVisible();
});

test('S-P-11. Несуществующая организация', async ({ page }) => {
  await page.goto(`/#/organizations/${NO_SUCH_ID}`);
  await expect(page.getByText('Организация не найдена')).toBeVisible();
});

test('S-P-12. Гость на странице организации отправляется на вход', async ({ page }) => {
  await page.goto(`/#/organizations/${ORG_ID}`);
  await page.getByRole('link', { name: 'Войдите, чтобы подать заявку' }).click();
  await expect(page).toHaveURL(/#\/login/);
});

test('S-P-14. Несуществующий пользователь', async ({ page }) => {
  await page.goto(`/#/users/${NO_SUCH_ID}`);
  await expect(page.getByText('Пользователь не найден')).toBeVisible();
});

test('S-P-18. Старая ссылка /events-past ведёт на /videos', async ({ page }) => {
  await page.goto('/#/events-past');
  await expect(page).toHaveURL(/#\/videos/);
});

test('S-P-19. Неизвестный адрес: страница 404', async ({ page }) => {
  await page.goto('/#/no-such-page-e2e');
  await expect(page.getByText('Страница не найдена')).toBeVisible();
});
