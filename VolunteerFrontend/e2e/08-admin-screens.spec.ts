import { expect, test } from '@playwright/test';
import { call, freshUser, loginApi, resetLimits } from './support/api';
import { closeDb, query } from './support/db';
import { USER_ID, applyAndApprove, createEvent, eventBody, participationOf } from './support/data';
import { USERS } from './support/env';
import { apiFrom, closeRolePages, pageAs } from './support/roles';

// Раздел 7.5 документа: админка. Блокировка и смена роли проверяются на одноразовых пользователях.

test.beforeEach(async () => { await resetLimits(); });
test.afterEach(async () => { await closeRolePages(); });
test.afterAll(async () => { await closeDb(); });

const userIdOf = async (email: string) =>
  (await query<{ id: string }>('SELECT BIN_TO_UUID(id) AS id FROM users WHERE email = ?', [email]))[0].id;

test('S-D-02. Блокировка и разблокировка волонтёра', async ({ browser, request }) => {
  const user = await freshUser(request, 'block');
  const { accessToken, refreshToken } = await loginApi(request, user.email, user.password);
  const admin = await pageAs(browser, 'admin');
  const id = await userIdOf(user.email);

  expect((await apiFrom(admin, 'POST', `/api/admin/users/${id}/block`, { reason: 'Проверка автотестом' })).status).toBe(204);
  expect((await call(request, accessToken, 'GET', '/api/users/me')).status).toBe(401);
  expect((await request.post('/api/auth/refresh', { data: { refreshToken } })).status()).toBe(401);
  expect((await request.post('/api/auth/login', { data: { email: user.email, password: user.password } })).status()).not.toBe(200);

  await resetLimits();
  expect((await apiFrom(admin, 'POST', `/api/admin/users/${id}/unblock`, {})).status).toBeLessThan(300);
  await loginApi(request, user.email, user.password);
});

test('S-D-03. Админ не может заблокировать себя', async ({ browser }) => {
  const admin = await pageAs(browser, 'admin');
  expect((await apiFrom(admin, 'POST', `/api/admin/users/${USER_ID.admin}/block`, { reason: 'Сам себя' })).status).toBe(400);
  const rows = await query<{ a: number }>('SELECT is_active AS a FROM users WHERE id = UUID_TO_BIN(?)', [USER_ID.admin]);
  expect(Number(rows[0].a)).toBe(1);
});

test('S-D-04. Админ не может удалить себя', async ({ browser }) => {
  const admin = await pageAs(browser, 'admin');
  expect((await apiFrom(admin, 'DELETE', `/api/admin/users/${USER_ID.admin}`)).status).toBe(400);
  expect((await apiFrom(admin, 'GET', '/api/users/me')).status).toBe(200);
});

test('S-D-05. Сделать волонтёра организатором', async ({ browser, request }) => {
  const user = await freshUser(request, 'promote');
  const admin = await pageAs(browser, 'admin');
  const id = await userIdOf(user.email);
  const res = await apiFrom(admin, 'POST', `/api/admin/users/${id}/change-role`, { newRole: 'Organizer' });
  expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
  const { accessToken } = await loginApi(request, user.email, user.password);
  expect((await call(request, accessToken, 'GET', '/api/organizer/summary')).status).toBe(200);
});

test('S-D-06. Организация с занятым именем в другом регистре', async ({ browser }) => {
  const admin = await pageAs(browser, 'admin');
  const res = await apiFrom(admin, 'POST', '/api/organizations', { name: 'e2e ОРГАНИЗАЦИЯ', description: 'Дубликат', city: 'Тирасполь' });
  expect([400, 409]).toContain(res.status);
  const rows = await query<{ n: number }>("SELECT COUNT(*) AS n FROM organizations WHERE name_key = 'e2e организация'");
  expect(Number(rows[0].n)).toBe(1);
});

test('S-D-08. Запрещённое выражение не проходит в описание мероприятия', async ({ browser }) => {
  const admin = await pageAs(browser, 'admin');
  const term = `запретка${Date.now()}`;
  const added = await apiFrom<{ id: string }>(admin, 'POST', '/api/admin/moderation/blocked-terms', { term, mode: 'Substring' });
  expect(added.status, JSON.stringify(added.body)).toBeLessThan(300);
  try {
    const organizer = await pageAs(browser, 'organizer');
    const body = { ...eventBody(), description: `Описание со словом ${term} внутри.` };
    expect((await apiFrom(organizer, 'POST', '/api/events', body)).status).toBe(400);
    const rows = await query<{ n: number }>('SELECT COUNT(*) AS n FROM events WHERE title = ?', [body.title]);
    expect(Number(rows[0].n)).toBe(0);
  } finally {
    if (added.body?.id) await apiFrom(admin, 'DELETE', `/api/admin/moderation/blocked-terms/${added.body.id}`);
  }
});

test('S-D-13. Новость: создать, опубликовать, снять, архив, восстановить', async ({ browser, page }) => {
  const admin = await pageAs(browser, 'admin');
  const title = `E2E новость ${Date.now()}`;
  const news = await apiFrom<{ id: string }>(admin, 'POST', '/api/news', { title, content: 'Текст новости для автотеста.', summary: 'Кратко' });
  expect(news.status).toBe(201);
  const id = news.body.id;
  const guestSees = async () => { await resetLimits(); return (await page.request.get(`/api/news/${id}`)).status(); };

  expect(await guestSees()).toBe(404);
  expect((await apiFrom(admin, 'POST', `/api/admin/news/${id}/publish`, {})).status).toBeLessThan(300);
  expect(await guestSees()).toBe(200);
  await page.goto(`/#/news/${id}`);
  await expect(page.getByRole('heading', { name: title })).toBeVisible();

  // Архивировать можно только опубликованную новость.
  expect((await apiFrom(admin, 'POST', `/api/admin/news/${id}/archive`, {})).status).toBeLessThan(300);
  expect(await guestSees()).toBe(404);
  expect((await apiFrom(admin, 'POST', `/api/admin/news/${id}/restore`, {})).status).toBeLessThan(300);
  expect((await apiFrom(admin, 'POST', `/api/admin/news/${id}/restore`, {})).status).toBe(400);

  expect((await apiFrom(admin, 'POST', `/api/admin/news/${id}/publish`, {})).status).toBeLessThan(300);
  expect((await apiFrom(admin, 'POST', `/api/admin/news/${id}/unpublish`, {})).status).toBeLessThan(300);
  expect(await guestSees()).toBe(404);
});

test('S-D-14. Опубликованную новость удалить нельзя', async ({ browser }) => {
  const admin = await pageAs(browser, 'admin');
  const news = await apiFrom<{ id: string }>(admin, 'POST', '/api/news', { title: `E2E удаление ${Date.now()}`, content: 'Текст новости для автотеста.', summary: 'Кратко' });
  expect((await apiFrom(admin, 'POST', `/api/admin/news/${news.body.id}/publish`, {})).status).toBeLessThan(300);
  expect((await apiFrom(admin, 'DELETE', `/api/news/${news.body.id}`)).status).toBe(400);
});

test('S-D-15. Массовое одобрение при нехватке мест', async ({ browser, request }) => {
  const organizer = await pageAs(browser, 'organizer');
  const volunteer = await pageAs(browser, 'volunteer');
  const ev = await createEvent(organizer, { publish: true, max: 1 });
  expect((await apiFrom(volunteer, 'POST', `/api/events/${ev.id}/apply`)).status).toBe(201);
  const other = await freshUser(request, 'bulk');
  const { accessToken } = await loginApi(request, other.email, other.password);
  expect((await call(request, accessToken, 'POST', `/api/events/${ev.id}/apply`)).status).toBe(201);
  const ids = [(await participationOf(USERS.volunteer, ev.id)).id, (await participationOf(other.email, ev.id)).id];

  const admin = await pageAs(browser, 'admin');
  const res = await apiFrom<{ approvedCount: number }>(admin, 'POST', '/api/admin/participations/bulk-approve', { participationIds: ids, comment: null });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  expect(res.body.approvedCount).toBe(1);
  const approved = await query<{ n: number }>("SELECT COUNT(*) AS n FROM participations WHERE event_id = UUID_TO_BIN(?) AND status = 'Approved'", [ev.id]);
  expect(Number(approved[0].n)).toBe(1);
});

test('S-D-16. Вернуть одобренную заявку на рассмотрение', async ({ browser }) => {
  const organizer = await pageAs(browser, 'organizer');
  const ev = await createEvent(organizer, { publish: true, max: 1 });
  const pid = await applyAndApprove(organizer, await pageAs(browser, 'volunteer'), USERS.volunteer, ev.id);
  const admin = await pageAs(browser, 'admin');
  const res = await apiFrom(admin, 'POST', `/api/admin/participations/${pid}/return-to-pending`, { comment: null });
  expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
  expect((await participationOf(USERS.volunteer, ev.id)).status).toBe('Pending');
  // Место освободилось: событие снова принимает заявки.
  const ev2 = await apiFrom<{ approvedCount?: number; approvedParticipants?: number }>(admin, 'GET', `/api/events/${ev.id}`);
  const taken = ev2.body.approvedCount ?? ev2.body.approvedParticipants;
  if (taken !== undefined) expect(taken).toBe(0);
});

test('S-D-21. Волонтёр не получает доступа к админскому API', async ({ browser }) => {
  const volunteer = await pageAs(browser, 'volunteer');
  for (const [method, path] of [
    ['GET', '/api/admin/dashboard'], ['GET', '/api/admin/users'], ['GET', '/api/admin/audit-log'],
    ['POST', `/api/admin/users/${USER_ID.organizer}/block`], ['GET', '/api/admin/database/tables'],
    ['POST', '/api/news'], ['POST', '/api/organizations'],
  ] as const) {
    const res = await apiFrom(volunteer, method, path, method === 'POST' ? {} : undefined);
    expect([401, 403], `${method} ${path}`).toContain(res.status);
  }
});
