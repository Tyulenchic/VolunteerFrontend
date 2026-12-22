import { expect, test, type Browser, type Page } from '@playwright/test';
import { waitForApi } from './support/auth';
import { closeDb, query } from './support/db';
import { PASSWORD, USERS, runId } from './support/env';
import { apiFrom, closeRolePages, pageAs } from './support/roles';
import { hoursFromNow } from './support/time';

// Дополнительные и негативные сценарии из раздела 5 документа. Каждый тест готовит свои данные сам.

test.afterEach(async () => { await closeRolePages(); });
test.afterAll(async () => { await closeDb(); });

type Ev = { id: string; status: string };

/** Мероприятие организатора e2e: черновик или опубликованное, с лимитом мест. */
async function createEvent(organizer: Page, opts: { max?: number; publish?: boolean } = {}): Promise<Ev> {
  const res = await apiFrom<Ev>(organizer, 'POST', '/api/events', {
    title: `E2E neg ${runId()}`, description: 'Негативный сценарий автотеста.', location: 'Тирасполь',
    startsAt: hoursFromNow(24).toISOString(), endsAt: hoursFromNow(27).toISOString(),
    maxParticipants: opts.max ?? null, category: 'Social',
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  if (opts.publish) expect((await apiFrom(organizer, 'POST', `/api/events/${res.body.id}/publish`)).status).toBe(204);
  return res.body;
}

async function participationOf(email: string, eventId: string) {
  const rows = await query<{ id: string; status: string }>(
    `SELECT BIN_TO_UUID(p.id) AS id, p.status FROM participations p JOIN users u ON u.id = p.user_id
      WHERE u.email = ? AND p.event_id = UUID_TO_BIN(?)`, [email, eventId]);
  return rows[0];
}

async function organizerAndVolunteer(browser: Browser) {
  return { organizer: await pageAs(browser, 'organizer'), volunteer: await pageAs(browser, 'volunteer') };
}

test('N-04. Регистрация на занятый email отвечает так же, как на новый', async ({ page }) => {
  const before = await query<{ n: number }>('SELECT COUNT(*) AS n FROM users');
  await page.goto('/#/register');
  await page.getByPlaceholder('your@email.com', { exact: true }).fill(USERS.volunteer);
  await page.getByPlaceholder('••••••••').nth(0).fill(PASSWORD);
  await page.getByPlaceholder('••••••••').nth(1).fill(PASSWORD);
  await page.getByRole('checkbox').check();
  const register = waitForApi(page, 'POST', /\/api\/auth\/register$/);
  await page.getByRole('button', { name: 'Создать аккаунт' }).click();
  expect((await register).status()).toBe(202);
  await expect(page.getByRole('heading', { name: 'Проверьте почту' })).toBeVisible();
  const after = await query<{ n: number }>('SELECT COUNT(*) AS n FROM users');
  expect(after[0].n).toBe(before[0].n);
});

test('N-05. Неверный пароль: 401 без раскрытия причины', async ({ page }) => {
  await page.goto('/#/login');
  await page.locator('#login-name').fill(USERS.volunteer);
  await page.getByPlaceholder('••••••••').fill('НеверныйПароль123');
  const login = waitForApi(page, 'POST', /\/api\/auth\/login$/);
  await page.getByRole('button', { name: 'Войти' }).click();
  expect((await login).status()).toBe(401);
  await expect(page.getByRole('alert')).toContainText(/Неверн/);
  await query('DELETE FROM auth_attempts');
});

test('N-07. Мест нет: вторая заявка получает 409 EventFull', async ({ browser }) => {
  const { organizer, volunteer } = await organizerAndVolunteer(browser);
  const ev = await createEvent(organizer, { max: 1, publish: true });
  expect((await apiFrom(volunteer, 'POST', `/api/events/${ev.id}/apply`)).status).toBe(201);
  const p = await participationOf(USERS.volunteer, ev.id);
  expect((await apiFrom(organizer, 'POST', `/api/organizer/participations/${p.id}/approve`, { comment: null })).status).toBeLessThan(300);

  const other = await pageAs(browser, 'otherOrganizer');
  await other.goto(`/#/events/${ev.id}`);
  const full = await apiFrom(other, 'POST', `/api/events/${ev.id}/apply`);
  expect(full.status).toBe(409);
});

test('N-08. Отзыв заявки и повторная подача со страницы /events', async ({ browser }) => {
  const { organizer, volunteer } = await organizerAndVolunteer(browser);
  const ev = await createEvent(organizer, { publish: true });
  expect((await apiFrom(volunteer, 'POST', `/api/events/${ev.id}/apply`)).status).toBe(201);

  // Отзыв на странице мероприятия.
  await volunteer.goto(`/#/events/${ev.id}`);
  await volunteer.getByRole('button', { name: 'Отозвать заявку' }).click();
  const cancel = waitForApi(volunteer, 'POST', /\/api\/participations\/[^/]+\/cancel$/);
  await volunteer.getByRole('dialog').getByRole('button', { name: 'Отозвать' }).click();
  expect((await cancel).status()).toBeLessThan(300);
  expect((await participationOf(USERS.volunteer, ev.id)).status).toBe('Withdrawn');

  // Повторная подача на афише: отозванная заявка считается отсутствующей.
  await volunteer.goto('/#/events');
  const ticket = volunteer.locator(`#ev-${ev.id}`);
  await expect(ticket.getByRole('button', { name: 'Подать заявку' })).toBeVisible();
  const apply = waitForApi(volunteer, 'POST', new RegExp(`/api/events/${ev.id}/apply$`));
  await ticket.getByRole('button', { name: 'Подать заявку' }).click();
  expect((await apply).status()).toBe(201);
  expect((await participationOf(USERS.volunteer, ev.id)).status).toBe('Pending');
});

test('N-09. Отклонённая заявка: повторно подать нельзя', async ({ browser }) => {
  const { organizer, volunteer } = await organizerAndVolunteer(browser);
  const ev = await createEvent(organizer, { publish: true });
  expect((await apiFrom(volunteer, 'POST', `/api/events/${ev.id}/apply`)).status).toBe(201);
  const p = await participationOf(USERS.volunteer, ev.id);
  expect((await apiFrom(organizer, 'POST', `/api/organizer/participations/${p.id}/reject`, { comment: 'Нет мест по возрасту' })).status).toBeLessThan(300);
  await volunteer.goto(`/#/events/${ev.id}`);
  await expect(volunteer.getByText('Заявка отклонена')).toBeVisible();
  await expect(volunteer.getByText(/Нет мест по возрасту/)).toBeVisible();
  // PHP-4: повторная подача отвечает 200 с текущей заявкой; она остаётся отклонённой, заново в «Ожидает» не попадает.
  const again = await apiFrom<{ id: string; status: string }>(volunteer, 'POST', `/api/events/${ev.id}/apply`);
  expect(again.status).toBe(200);
  expect(again.body).toMatchObject({ id: p.id, status: 'Rejected' });
  expect((await participationOf(USERS.volunteer, ev.id)).status).toBe('Rejected');
});

test('N-10. Отменённое мероприятие не принимает заявки', async ({ browser }) => {
  const { organizer, volunteer } = await organizerAndVolunteer(browser);
  const ev = await createEvent(organizer, { publish: true });
  expect((await apiFrom(organizer, 'POST', `/api/events/${ev.id}/cancel`, {})).status).toBe(204);
  const res = await apiFrom(volunteer, 'POST', `/api/events/${ev.id}/apply`);
  expect(res.status).toBe(400);
  await volunteer.goto(`/#/events/${ev.id}`);
  await expect(volunteer.getByRole('button', { name: 'Подать заявку' })).toHaveCount(0);
});

test('N-11. Опубликованное мероприятие удалить нельзя', async ({ browser }) => {
  const organizer = await pageAs(browser, 'organizer');
  const ev = await createEvent(organizer, { publish: true });
  expect((await apiFrom(organizer, 'DELETE', `/api/events/${ev.id}`)).status).toBe(400);
  await organizer.goto('/#/organizer/events');
  const title = (await apiFrom<{ title: string }>(organizer, 'GET', `/api/events/${ev.id}`)).body.title;
  await expect(organizer.locator('li', { hasText: title }).getByRole('button', { name: 'Удалить мероприятие' })).toHaveCount(0);
});

test('N-12. Организатор чужой организации не управляет мероприятием', async ({ browser }) => {
  const organizer = await pageAs(browser, 'organizer');
  const ev = await createEvent(organizer);
  const other = await pageAs(browser, 'otherOrganizer');
  const res = await apiFrom(other, 'POST', `/api/events/${ev.id}/publish`);
  expect([403, 404]).toContain(res.status);
  const volunteer = await pageAs(browser, 'volunteer');
  expect([401, 403]).toContain((await apiFrom(volunteer, 'GET', '/api/admin/dashboard')).status);
});
