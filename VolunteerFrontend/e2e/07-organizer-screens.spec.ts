import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { waitForApi } from './support/auth';
import { call, freshUser, loginApi, resetLimits } from './support/api';
import { closeDb, query } from './support/db';
import { OTHER_ORG_ID, ORG_ID, applyAndApprove, createEvent, eventBody, participationOf, type Ev } from './support/data';
import { USERS } from './support/env';
import { apiFrom, closeRolePages, pageAs } from './support/roles';
import { hoursFromNow } from './support/time';

// Раздел 7.4 документа: кабинет организатора. Правила проверяются на API, а там, где проверка живёт в форме, через интерфейс.

test.beforeEach(async () => { await resetLimits(); });
test.afterEach(async () => { await closeRolePages(); });
test.afterAll(async () => { await closeDb(); });

const countEvents = async (title: string) =>
  Number((await query<{ n: number }>('SELECT COUNT(*) AS n FROM events WHERE title = ?', [title]))[0].n);

/** Одноразовый волонтёр подаёт заявку на мероприятие. */
async function freshApplicant(request: APIRequestContext, eventId: string, tag: string) {
  const user = await freshUser(request, tag);
  const { accessToken } = await loginApi(request, user.email, user.password);
  const res = await call(request, accessToken, 'POST', `/api/events/${eventId}/apply`);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return { ...user, participation: await participationOf(user.email, eventId) };
}

async function openCreateDialog(page: Page) {
  await page.goto('/#/organizer/events');
  await page.getByRole('button', { name: /Создать мероприятие/ }).first().click();
  return page.getByRole('dialog');
}

test('S-O-02. Создание без категории: форма не отправляется', async ({ browser }) => {
  const page = await pageAs(browser, 'organizer');
  const sent: string[] = [];
  page.on('request', r => { if (r.method() === 'POST' && /\/api\/events$/.test(new URL(r.url()).pathname)) sent.push(r.url()); });
  const dialog = await openCreateDialog(page);
  await dialog.getByPlaceholder('Название мероприятия').fill('E2E без категории');
  await dialog.getByPlaceholder('Подробное описание мероприятия').fill('Проверка обязательной категории.');
  await dialog.getByPlaceholder('Адрес или описание места').fill('Тирасполь');
  await dialog.getByRole('button', { name: 'Создать мероприятие' }).click();
  await page.waitForTimeout(500);
  expect(sent).toHaveLength(0);
  await expect(dialog).toBeVisible();
});

test('S-O-03. Окончание раньше начала', async ({ browser }) => {
  const page = await pageAs(browser, 'organizer');
  const body = { ...eventBody(), startsAt: hoursFromNow(30).toISOString(), endsAt: hoursFromNow(25).toISOString() };
  expect((await apiFrom(page, 'POST', '/api/events', body)).status).toBe(400);
  expect(await countEvents(body.title)).toBe(0);
});

test('S-O-04. Пустое название', async ({ browser }) => {
  const page = await pageAs(browser, 'organizer');
  const body = { ...eventBody(), title: '   ' };
  expect((await apiFrom(page, 'POST', '/api/events', body)).status).toBe(400);
});

test('S-O-05. «Завершить» до начала мероприятия', async ({ browser }) => {
  const page = await pageAs(browser, 'organizer');
  const ev = await createEvent(page, { publish: true });
  expect((await apiFrom(page, 'POST', `/api/events/${ev.id}/complete`)).status).toBe(400);
  expect((await apiFrom<Ev>(page, 'GET', `/api/events/${ev.id}`)).body.status).toBe('Published');
});

test('S-O-06. Лимит мест меньше числа одобренных', async ({ browser, request }) => {
  const organizer = await pageAs(browser, 'organizer');
  const ev = await createEvent(organizer, { publish: true, max: 2 });
  const body = eventBody({ max: 2, title: ev.title });
  await applyAndApprove(organizer, await pageAs(browser, 'volunteer'), USERS.volunteer, ev.id);
  const other = await freshApplicant(request, ev.id, 'limit');
  expect((await apiFrom(organizer, 'POST', `/api/organizer/participations/${other.participation.id}/approve`, { comment: null })).status).toBeLessThan(300);
  const res = await apiFrom(organizer, 'PUT', `/api/events/${ev.id}`, { ...body, maxParticipants: 1 });
  expect(res.status, JSON.stringify(res.body)).toBe(400);
});

test('S-O-07. Опубликованному нельзя поставить окончание в прошлом', async ({ browser }) => {
  const organizer = await pageAs(browser, 'organizer');
  const ev = await createEvent(organizer, { publish: true });
  const res = await apiFrom(organizer, 'PUT', `/api/events/${ev.id}`, {
    ...eventBody({ title: ev.title }), startsAt: hoursFromNow(-5).toISOString(), endsAt: hoursFromNow(-2).toISOString(),
  });
  expect(res.status, JSON.stringify(res.body)).toBe(400);
});

test('S-O-08. Повторная публикация', async ({ browser }) => {
  const organizer = await pageAs(browser, 'organizer');
  const ev = await createEvent(organizer, { publish: true });
  expect((await apiFrom(organizer, 'POST', `/api/events/${ev.id}/publish`)).status).toBe(400);
});

test('S-O-09. Подтвердить присутствие до завершения', async ({ browser }) => {
  const organizer = await pageAs(browser, 'organizer');
  const ev = await createEvent(organizer, { publish: true });
  const pid = await applyAndApprove(organizer, await pageAs(browser, 'volunteer'), USERS.volunteer, ev.id);
  expect((await apiFrom(organizer, 'POST', `/api/organizer/participations/${pid}/confirm-attendance`)).status).toBe(400);
});

test('S-O-10. Одобрить заявку при заполненном лимите', async ({ browser, request }) => {
  const organizer = await pageAs(browser, 'organizer');
  const ev = await createEvent(organizer, { publish: true, max: 1 });
  const second = await freshApplicant(request, ev.id, 'full');
  await applyAndApprove(organizer, await pageAs(browser, 'volunteer'), USERS.volunteer, ev.id);
  const res = await apiFrom(organizer, 'POST', `/api/organizer/participations/${second.participation.id}/approve`, { comment: null });
  expect(res.status).toBe(409);
  expect((await participationOf(second.email, ev.id)).status).toBe('Pending');
});

test('S-O-11. Принять волонтёра в организацию', async ({ browser, request }) => {
  const user = await freshUser(request, 'member');
  const { accessToken } = await loginApi(request, user.email, user.password);
  const message = `E2E хочу вступить ${Date.now()}`;
  expect((await call(request, accessToken, 'POST', `/api/organizations/${ORG_ID}/apply`, { message })).status).toBe(201);

  const organizer = await pageAs(browser, 'organizer');
  await organizer.goto('/#/organizer/applications');
  const row = organizer.locator('li', { hasText: message });
  await row.getByRole('button', { name: 'Принять' }).click();
  const approve = waitForApi(organizer, 'POST', /\/api\/organizer\/membership-applications\/[^/]+\/approve$/);
  await organizer.getByRole('dialog').getByRole('button', { name: 'Принять' }).click();
  expect((await approve).status()).toBeLessThan(300);

  const mine = await call(request, accessToken, 'GET', '/api/organizations/mine/memberships');
  expect(JSON.stringify(mine.body)).toContain(ORG_ID);
});

test('S-O-12. Отклонить заявку в организацию с комментарием', async ({ browser, request }) => {
  const user = await freshUser(request, 'rejectmember');
  const { accessToken } = await loginApi(request, user.email, user.password);
  const app = await call(request, accessToken, 'POST', `/api/organizations/${ORG_ID}/apply`, { message: null });
  expect(app.status).toBe(201);
  const organizer = await pageAs(browser, 'organizer');
  const note = 'Набор на этот сезон закрыт';
  const res = await apiFrom(organizer, 'POST', `/api/organizer/membership-applications/${app.body.id}/reject`, { note, comment: note });
  expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
  const mine = await call(request, accessToken, 'GET', '/api/organizations/mine/applications');
  const text = JSON.stringify(mine.body);
  expect(text).toContain('Rejected');
  expect(text).toContain(note);
});

test('S-O-13. Публикация организации: создать, скрыть, показать, удалить', async ({ browser, page }) => {
  const organizer = await pageAs(browser, 'organizer');
  const text = `E2E публикация ${Date.now()}`;
  const post = await apiFrom<{ id: string }>(organizer, 'POST', `/api/organizations/${ORG_ID}/posts`, { text });
  expect(post.status, JSON.stringify(post.body)).toBe(201);
  // Ответы публичных списков гостю API кэширует на сервере (PUBLIC_CACHE_SECONDS), поэтому перед проверкой кэш чистится.
  const visible = async () => { await resetLimits(); return JSON.stringify((await (await page.request.get(`/api/organizations/${ORG_ID}/posts`)).json())).includes(text); };
  expect(await visible()).toBe(true);

  const admin = await pageAs(browser, 'admin');
  expect((await apiFrom(admin, 'POST', `/api/organization-posts/${post.body.id}/hide`)).status).toBeLessThan(300);
  expect(await visible()).toBe(false);
  expect((await apiFrom(admin, 'POST', `/api/organization-posts/${post.body.id}/show`)).status).toBeLessThan(300);
  expect(await visible()).toBe(true);
  expect((await apiFrom(organizer, 'DELETE', `/api/organization-posts/${post.body.id}`)).status).toBeLessThan(300);
  expect(await visible()).toBe(false);
});

test('S-O-14. Публикация без текста и фото', async ({ browser }) => {
  const organizer = await pageAs(browser, 'organizer');
  expect((await apiFrom(organizer, 'POST', `/api/organizations/${ORG_ID}/posts`, { text: '' })).status).toBe(400);
});

test('S-O-15. Чужая организация: управление закрыто', async ({ browser }) => {
  const organizer = await pageAs(browser, 'organizer');
  expect([403, 404]).toContain((await apiFrom(organizer, 'GET', `/api/organizations/${OTHER_ORG_ID}/members`)).status);
  expect([403, 404]).toContain((await apiFrom(organizer, 'PUT', `/api/organizations/${OTHER_ORG_ID}`, {
    name: 'Взлом', description: 'Чужая организация', city: 'Бендеры',
  })).status);
  expect([403, 404]).toContain((await apiFrom(organizer, 'POST', `/api/organizations/${OTHER_ORG_ID}/posts`, { text: 'Чужая публикация' })).status);
  const name = (await query<{ name: string }>('SELECT name FROM organizations WHERE id = UUID_TO_BIN(?)', [OTHER_ORG_ID]))[0].name;
  expect(name).toBe('E2E Другая организация');
});

test('S-O-16. Видео с неверной ссылкой', async ({ browser }) => {
  const organizer = await pageAs(browser, 'organizer');
  const res = await apiFrom(organizer, 'POST', '/api/video-links', { title: 'E2E видео', url: 'not a url', organizationId: ORG_ID });
  expect(res.status).toBe(400);
  const js = await apiFrom(organizer, 'POST', '/api/video-links', { title: 'E2E видео', url: 'javascript:alert(1)', organizationId: ORG_ID });
  expect(js.status).toBe(400);
});

test('S-O-17. Организатор не меняет мероприятие чужой организации', async ({ browser }) => {
  const organizer = await pageAs(browser, 'organizer');
  const ev = await createEvent(organizer);
  const other = await pageAs(browser, 'otherOrganizer');
  expect([403, 404]).toContain((await apiFrom(other, 'PUT', `/api/events/${ev.id}`, eventBody({ title: 'Взлом' }))).status);
  expect([403, 404]).toContain((await apiFrom(other, 'DELETE', `/api/events/${ev.id}`)).status);
  expect((await apiFrom<Ev>(organizer, 'GET', `/api/events/${ev.id}`)).body.title).toBe(ev.title);
});
