import { expect, test, type Browser, type BrowserContextOptions } from '@playwright/test';
import { loginViaUi, waitForApi } from './support/auth';
import { closeDb, emailsTo, issueEmailToken, query } from './support/db';
import { PASSWORD, runId } from './support/env';
import { apiFrom, closeRolePages, pageAs, pageWith } from './support/roles';
import { hoursFromNow, localInput } from './support/time';

// Сквозной сценарий из раздела 4 документа «VolunteerPMR — поведение системы и сценарии e2e-тестов».
// Шаги идут строго по порядку и передают друг другу данные (email волонтёра, id мероприятия).

test.describe.configure({ mode: 'serial' });

const id = runId();
const volunteer = { email: `e2e.v${id}@example.com`, firstName: 'Тест', lastName: `Волонтёр${id}` };
const eventTitle = `E2E ${id}`;
let eventId = '';
let volunteerState: BrowserContextOptions['storageState'];

const pageAsVolunteer = (browser: Browser) => pageWith(browser, volunteerState);

test.afterEach(async () => { await closeRolePages(); });
test.afterAll(async () => { await closeDb(); });

test('Шаг 1. Гость смотрит афишу', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  const list = waitForApi(page, 'GET', /\/api\/events\/actual$/);
  await page.goto('/#/events');
  expect((await list).status()).toBe(200);
  // В чистой базе опубликованных мероприятий может не быть: проверяем, что страница отрисовалась без ошибок.
  await expect(page.locator('main, #root').first()).toBeVisible();
  expect(errors, 'ошибки JS на странице').toEqual([]);
});

test('Шаг 2. Регистрация', async ({ page }) => {
  await page.goto('/#/register');
  await page.getByPlaceholder('Иван', { exact: true }).fill(volunteer.firstName);
  await page.getByPlaceholder('Иванов').fill(volunteer.lastName);
  await page.getByPlaceholder('your@email.com', { exact: true }).fill(volunteer.email);
  await page.getByPlaceholder('••••••••').nth(0).fill(PASSWORD);
  await page.getByPlaceholder('••••••••').nth(1).fill(PASSWORD);
  await page.getByRole('checkbox').check();
  const register = waitForApi(page, 'POST', /\/api\/auth\/register$/);
  await page.getByRole('button', { name: 'Создать аккаунт' }).click();
  expect((await register).status()).toBe(202);
  await expect(page.getByRole('heading', { name: 'Проверьте почту' })).toBeVisible();

  const [user] = await query<{ email_confirmed: number; role: string }>(
    'SELECT email_confirmed, role FROM users WHERE email = ?', [volunteer.email]);
  expect(user).toMatchObject({ email_confirmed: 0, role: 'Volunteer' });
  const mails = await emailsTo(volunteer.email);
  expect(mails.map(m => m.type)).toContain('EmailConfirmation');
  // Токены в браузере не сохраняются до подтверждения email.
  expect(await page.evaluate(() => Object.keys(localStorage).filter(k => /token/i.test(k)))).toEqual([]);
});

test('Шаг 3. Вход до подтверждения email отклоняется', async ({ page }) => {
  await page.goto('/#/login');
  await page.locator('#login-name').fill(volunteer.email);
  await page.getByPlaceholder('••••••••').fill(PASSWORD);
  const login = waitForApi(page, 'POST', /\/api\/auth\/login$/);
  await page.getByRole('button', { name: 'Войти' }).click();
  expect((await login).status()).toBe(401);
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page).toHaveURL(/#\/login/);
});

test('Шаг 4. Подтверждение email', async ({ page }) => {
  const token = await issueEmailToken(volunteer.email, 'confirm-email');
  await page.goto(`/#/confirm-email?token=${encodeURIComponent(token)}`);
  const confirm = waitForApi(page, 'POST', /\/api\/auth\/confirm-email$/);
  await page.getByRole('button', { name: 'Подтвердить email' }).click();
  expect((await confirm).status()).toBe(200);
  const [user] = await query<{ email_confirmed: number }>('SELECT email_confirmed FROM users WHERE email = ?', [volunteer.email]);
  expect(user.email_confirmed).toBe(1);
});

test('Шаг 5. Вход и профиль', async ({ page }) => {
  await loginViaUi(page, volunteer.email);
  // После входа сайт сам идёт /profile → /users/{id}. Переход на /#/profile посреди этого перенаправления сбивал его:
  // адрес оставался /profile, а уже отработавший <Navigate> второй раз не срабатывал — пустая страница. Ждём, пока дойдёт.
  // Адрес меняется сразу, а страница рисуется в переходе React, пока грузится её чанк, — поэтому ждём сам профиль.
  await expect(page).toHaveURL(/#\/users\//);
  await expect(page.getByRole('main').getByText(volunteer.lastName).first()).toBeVisible();
  await page.goto('/#/profile');
  await expect(page).toHaveURL(/#\/(profile|users\/)/);
  await expect(page.getByRole('main').getByText(volunteer.lastName).first()).toBeVisible();
  volunteerState = await page.context().storageState();
});

test('Шаг 6. Организатор создаёт мероприятие (черновик)', async ({ browser }) => {
  const page = await pageAs(browser, 'organizer');
  await page.goto('/#/organizer/events');
  await page.getByRole('button', { name: /Создать мероприятие/ }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByPlaceholder('Название мероприятия').fill(eventTitle);
  await dialog.getByPlaceholder('Подробное описание мероприятия').fill('Мероприятие, созданное автотестом Playwright.');
  await dialog.getByPlaceholder('Адрес или описание места').fill('Тирасполь, ул. Тестовая, 1');
  // Начало час назад, конец через 3 часа: можно опубликовать, подать заявку и сразу завершить.
  const dates = dialog.locator('input[type="datetime-local"]');
  await dates.nth(0).fill(localInput(hoursFromNow(-1)));
  await dates.nth(1).fill(localInput(hoursFromNow(3)));
  await dialog.getByPlaceholder('Не ограничено').fill('2');
  // Категория — свой выпадающий список (CategoryPicker), не <select>: открыть и выбрать первую категорию.
  await dialog.locator('#event-category').click();
  await page.getByRole('listbox', { name: 'Категории' }).getByRole('option').first().click();
  const create = waitForApi(page, 'POST', /\/api\/events$/);
  await dialog.getByRole('button', { name: 'Создать мероприятие' }).click();
  const response = await create;
  expect(response.status()).toBe(201);
  eventId = (await response.json()).id;

  const row = page.locator('li', { hasText: eventTitle });
  await expect(row.getByText('Черновик')).toBeVisible();

  // Черновик не виден гостю.
  const guest = await pageWith(browser, undefined);
  const guestRes = await guest.request.get(`/api/events/${eventId}`);
  expect(guestRes.status()).toBe(404);
});

test('Шаг 7. Публикация', async ({ browser }) => {
  const page = await pageAs(browser, 'organizer');
  await page.goto('/#/organizer/events');
  const row = page.locator('li', { hasText: eventTitle });
  await row.getByRole('button', { name: 'Опубликовать' }).click();
  const publish = waitForApi(page, 'POST', new RegExp(`/api/events/${eventId}/publish$`));
  await page.getByRole('dialog').getByRole('button', { name: /Опубликовать/ }).click();
  expect((await publish).status()).toBe(204);
  await expect(page.getByText('Мероприятие опубликовано')).toBeVisible();
  await expect(row.getByText('Опубликовано')).toBeVisible();
});

test('Шаг 8. Волонтёр подаёт заявку', async ({ browser }) => {
  const page = await pageAsVolunteer(browser);
  await page.goto(`/#/events/${eventId}`);
  await page.getByRole('button', { name: 'Подать заявку' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox', { name: /подтверждаю участие/ }).check();
  const apply = waitForApi(page, 'POST', new RegExp(`/api/events/${eventId}/apply$`));
  await dialog.getByRole('button', { name: /Подать заявку/ }).click();
  expect((await apply).status()).toBe(201);
  await expect(page.getByRole('button', { name: /Отозвать заявку/ })).toBeVisible();

  const [p] = await query<{ status: string }>(
    `SELECT p.status FROM participations p JOIN users u ON u.id = p.user_id WHERE u.email = ? AND p.event_id = UUID_TO_BIN(?)`,
    [volunteer.email, eventId]);
  expect(p.status).toBe('Pending');

  // PHP-4: повторная заявка (повтор после потерянного ответа, двойной клик) — 200 с той же заявкой, новой не появляется.
  const again = await apiFrom<{ status: string }>(page, 'POST', `/api/events/${eventId}/apply`);
  expect(again.status).toBe(200);
  expect(again.body.status).toBe('Pending');
  const [count] = await query<{ c: number }>(
    `SELECT COUNT(*) AS c FROM participations p JOIN users u ON u.id = p.user_id WHERE u.email = ? AND p.event_id = UUID_TO_BIN(?)`,
    [volunteer.email, eventId]);
  expect(Number(count.c)).toBe(1);
});

test('Шаг 9. Организатор одобряет заявку', async ({ browser }) => {
  const page = await pageAs(browser, 'organizer');
  await page.goto(`/#/organizer/participations?eventId=${eventId}`);
  const row = page.locator('li', { hasText: volunteer.email });
  await row.getByRole('button', { name: /Одобрить/ }).click();
  const approve = waitForApi(page, 'POST', /\/api\/organizer\/participations\/[^/]+\/approve$/);
  await page.getByRole('dialog').getByRole('button', { name: 'Одобрить' }).click();
  expect((await approve).status()).toBeLessThan(300);
  await expect(page.getByText('Заявка одобрена')).toBeVisible();

  const [e] = await query<{ approved_participants_count: number }>(
    'SELECT approved_participants_count FROM events WHERE id = UUID_TO_BIN(?)', [eventId]);
  expect(e.approved_participants_count).toBe(1);
});

test('Шаг 10. Волонтёр видит решение', async ({ browser }) => {
  const page = await pageAsVolunteer(browser);
  const list = waitForApi(page, 'GET', /\/api\/notifications$/);
  await page.goto('/#/notifications');
  expect((await list).status()).toBe(200);
  await expect(page.getByText(eventTitle).first()).toBeVisible();

  const mine = waitForApi(page, 'GET', /\/api\/users\/me\/participations$/);
  await page.goto(`/#/events/${eventId}`);
  const body = await (await mine).json();
  expect(body.find((p: { eventId: string }) => p.eventId === eventId)?.status).toBe('Approved');
});

test('Шаг 11. Завершение и подтверждение присутствия', async ({ browser }) => {
  // API завершает мероприятие только после его окончания (Event::complete: endsAt <= now), а создано оно с концом
  // через 3 часа, чтобы шаги 7–10 успели подать и одобрить заявку. Переносим окончание в прошлое прямо в тестовой БД.
  await query(`UPDATE events SET ends_at = ? WHERE title = ?`, [new Date(Date.now() - 60_000), eventTitle]);
  const page = await pageAs(browser, 'organizer');
  await page.goto('/#/organizer/events');
  const row = page.locator('li', { hasText: eventTitle });
  await row.getByRole('button', { name: 'Завершить' }).click();
  const complete = waitForApi(page, 'POST', new RegExp(`/api/events/${eventId}/complete$`));
  await page.getByRole('dialog').getByRole('button', { name: 'Завершить' }).click();
  expect((await complete).status()).toBe(204);
  await expect(page.getByText('Мероприятие завершено')).toBeVisible();

  await page.goto(`/#/organizer/participations?eventId=${eventId}`);
  await page.getByRole('button', { name: 'Одобрены' }).click();
  const prow = page.locator('li', { hasText: volunteer.email });
  await prow.getByRole('button', { name: /Был на мероприятии/ }).click();
  const confirm = waitForApi(page, 'POST', /\/confirm-attendance$/);
  await page.getByRole('dialog').getByRole('button', { name: 'Подтвердить' }).click();
  expect((await confirm).status()).toBeLessThan(300);
  await expect(page.getByText('Присутствие подтверждено')).toBeVisible();

  const [p] = await query<{ status: string }>(
    'SELECT status FROM participations WHERE event_id = UUID_TO_BIN(?)', [eventId]);
  expect(p.status).toBe('AttendanceConfirmed');
});

test('Шаг 12. Завершённое мероприятие в истории', async ({ page }) => {
  const res = await page.request.get('/api/events/completed?skip=0&take=100');
  expect(res.status()).toBe(200);
  const items: { id: string }[] = (await res.json()).items;
  expect(items.map(e => e.id)).toContain(eventId);
  const one = await page.request.get(`/api/events/${eventId}`);
  expect((await one.json()).status).toBe('Completed');
  await page.goto(`/#/events/${eventId}`);
  await expect(page.getByRole('button', { name: 'Подать заявку' })).toHaveCount(0);
});

test('Шаг 13. Админ видит заявку и журнал аудита', async ({ browser }) => {
  const page = await pageAs(browser, 'admin');
  const parts = waitForApi(page, 'GET', /\/api\/admin\/participations$/);
  await page.goto('/#/admin/participations');
  expect((await parts).status()).toBe(200);
  const audit = waitForApi(page, 'GET', /\/api\/admin\/audit-log$/);
  await page.goto('/#/admin/audit-log');
  expect((await audit).status()).toBe(200);
});
