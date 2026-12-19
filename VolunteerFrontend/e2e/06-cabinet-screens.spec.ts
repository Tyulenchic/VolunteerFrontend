import { expect, test } from '@playwright/test';
import { waitForApi } from './support/auth';
import { call, freshUser, loginApi, resetLimits } from './support/api';
import { closeDb, query } from './support/db';
import { ORG_ID, OTHER_ORG_ID, applyAndApprove, createEvent } from './support/data';
import { USERS } from './support/env';
import { apiFrom, closeRolePages, pageAs } from './support/roles';

// Раздел 7.3 документа: личный кабинет. Опасные для сессий проверки (пароль, refresh-токен, лимиты заявок)
// выполняются от имени одноразовых пользователей.

test.beforeEach(async () => { await resetLimits(); });
test.afterEach(async () => { await closeRolePages(); });
test.afterAll(async () => { await closeDb(); });

test('S-U-01. Изменить «О себе» и город, значения сохраняются', async ({ browser }) => {
  const page = await pageAs(browser, 'volunteer');
  const bio = `E2E о себе ${Date.now()}`;
  await page.goto('/#/profile');
  await page.getByRole('button', { name: 'Редактировать профиль' }).click();
  await page.locator('#pf-bio').fill(bio);
  const city = page.locator('#pf-city');
  const options = await city.locator('option').evaluateAll(os => os.map(o => (o as HTMLOptionElement).value).filter(Boolean));
  const current = await city.inputValue();
  const nextCity = options.find(o => o !== current);
  if (nextCity) await city.selectOption(nextCity);
  const save = waitForApi(page, 'PUT', /\/api\/users\/me$/);
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  expect((await save).status()).toBe(200);

  await page.reload();
  const me = await apiFrom<{ bio: string; city: string | null }>(page, 'GET', '/api/users/me');
  expect(me.body.bio).toBe(bio);
  if (nextCity) expect(me.body.city).toBe(nextCity);
});

test('S-U-02. «О себе» длиннее 1000 символов: API 400', async ({ browser }) => {
  const page = await pageAs(browser, 'volunteer');
  const before = (await apiFrom<{ bio: string }>(page, 'GET', '/api/users/me')).body.bio;
  const res = await apiFrom(page, 'PUT', '/api/users/me', { bio: 'я'.repeat(1001) });
  expect(res.status).toBe(400);
  expect((await apiFrom<{ bio: string }>(page, 'GET', '/api/users/me')).body.bio).toBe(before);
  // Поле в форме само не даёт ввести больше 1000 символов.
  await page.goto('/#/profile');
  await page.getByRole('button', { name: 'Редактировать профиль' }).click();
  await expect(page.locator('#pf-bio')).toHaveAttribute('maxlength', '1000');
});

test('S-U-03. Смена пароля с неверным текущим паролем', async ({ request }) => {
  const user = await freshUser(request, 'pwwrong');
  const { accessToken } = await loginApi(request, user.email, user.password);
  const res = await call(request, accessToken, 'PUT', '/api/users/me/password', { currentPassword: 'НеТотПароль2026!', newPassword: 'NewE2ePass2026!' });
  expect(res.status).toBe(400);
  await loginApi(request, user.email, user.password);
});

test('S-U-04. Новый пароль из числа распространённых', async ({ request }) => {
  const user = await freshUser(request, 'pwweak');
  const { accessToken } = await loginApi(request, user.email, user.password);
  const res = await call(request, accessToken, 'PUT', '/api/users/me/password', { currentPassword: user.password, newPassword: 'password123' });
  expect(res.status).toBe(400);
  await loginApi(request, user.email, user.password);
});

test('S-U-06. Аватар не-картинкой отклоняется', async ({ request }) => {
  const user = await freshUser(request, 'avatar');
  const { accessToken } = await loginApi(request, user.email, user.password);
  const res = await request.post('/api/users/me/avatar', {
    headers: { Authorization: `Bearer ${accessToken}` },
    multipart: { file: { name: 'avatar.txt', mimeType: 'text/plain', buffer: Buffer.from('это не картинка') } },
  });
  expect(res.status()).toBe(400);
  const me = await call(request, accessToken, 'GET', '/api/users/me');
  expect(me.body.avatarStatus ?? null).not.toBe('Pending');
});

test('S-U-08. «Прочитать все» обнуляет счётчик', async ({ browser }) => {
  const organizer = await pageAs(browser, 'organizer');
  const volunteer = await pageAs(browser, 'volunteer');
  const ev = await createEvent(organizer, { publish: true });
  await applyAndApprove(organizer, volunteer, USERS.volunteer, ev.id);
  await expect.poll(async () => (await apiFrom<{ count: number }>(volunteer, 'GET', '/api/notifications/unread-count')).body.count).toBeGreaterThan(0);

  await volunteer.goto('/#/notifications');
  const readAll = waitForApi(volunteer, 'POST', /\/api\/notifications\/read-all$/);
  await volunteer.getByRole('button', { name: 'Прочитать все' }).click();
  expect((await readAll).status()).toBeLessThan(300);
  expect((await apiFrom<{ count: number }>(volunteer, 'GET', '/api/notifications/unread-count')).body.count).toBe(0);
});

test('S-U-09. Фильтр «Непрочитанные» без новых уведомлений', async ({ browser }) => {
  const volunteer = await pageAs(browser, 'volunteer');
  await volunteer.goto('/#/notifications');
  expect((await apiFrom(volunteer, 'POST', '/api/notifications/read-all')).status).toBeLessThan(300);
  await volunteer.reload();
  await volunteer.getByRole('button', { name: 'Непрочитанные' }).click();
  await expect(volunteer.getByText('Непрочитанных уведомлений нет')).toBeVisible();
});

test('S-U-11. Повторно предъявленный refresh-токен после окна гонки завершает только свою сессию', async ({ request }) => {
  // Поведение по решению PHP-9 (Аня, 18.12.2026): окно гонки 60 с; повтор после окна — 401 и отзыв цепочки только этой
  // сессии, другие устройства не затронуты. Было: отзыв всех сессий.
  const user = await freshUser(request, 'refresh');
  const first = await loginApi(request, user.email, user.password);
  const other = await loginApi(request, user.email, user.password);
  const rotated = await request.post('/api/auth/refresh', { data: { refreshToken: first.refreshToken } });
  expect(rotated.status()).toBe(200);
  // Повтор в первые 60 секунд API считает потерянным ответом или гонкой вкладок. Сдвигаем время ротации за окно.
  await query(`UPDATE refresh_tokens rt JOIN users u ON u.id = rt.user_id
                SET rt.revoked_at = rt.revoked_at - INTERVAL 2 MINUTE WHERE u.email = ? AND rt.revoked_at IS NOT NULL`, [user.email]);
  const reuse = await request.post('/api/auth/refresh', { data: { refreshToken: first.refreshToken } });
  expect(reuse.status()).toBe(401);
  // Цепочка этой сессии отозвана целиком: и новый токен из ротации больше не работает.
  expect((await request.post('/api/auth/refresh', { data: { refreshToken: (await rotated.json()).refreshToken } })).status()).toBe(401);
  // Вторая, ни в чём не замешанная сессия жива.
  expect((await request.post('/api/auth/refresh', { data: { refreshToken: other.refreshToken } })).status()).toBe(200);
});

test('S-U-11а. Ответ на обновление потерялся: повтор старого токена в окне 60 с даёт новую пару, сессия жива', async ({ request }) => {
  const user = await freshUser(request, 'refreshlost');
  const first = await loginApi(request, user.email, user.password);
  expect((await request.post('/api/auth/refresh', { data: { refreshToken: first.refreshToken } })).status()).toBe(200);
  // Клиент ответа не получил и повторяет со старым токеном.
  const retry = await request.post('/api/auth/refresh', { data: { refreshToken: first.refreshToken } });
  expect(retry.status()).toBe(200);
  const pair = await retry.json();
  expect(typeof pair.accessToken).toBe('string');
  expect((await request.post('/api/auth/refresh', { data: { refreshToken: pair.refreshToken } })).status()).toBe(200);
});

test('S-U-12. Повторная заявка в ту же организацию', async ({ browser, request }) => {
  const user = await freshUser(request, 'orgtwice');
  const { accessToken } = await loginApi(request, user.email, user.password);
  expect((await call(request, accessToken, 'POST', `/api/organizations/${ORG_ID}/apply`, { message: null })).status).toBe(201);
  expect((await call(request, accessToken, 'POST', `/api/organizations/${ORG_ID}/apply`, { message: null })).status).toBe(409);

  // На странице организации вместо кнопки подачи статус заявки.
  const page = await browser.newPage();
  await page.goto('/#/');
  await page.evaluate(t => { localStorage.setItem('accessToken', t.accessToken); localStorage.setItem('refreshToken', t.refreshToken); },
    await loginApi(request, user.email, user.password));
  await page.goto(`/#/organizations/${ORG_ID}`);
  await expect(page.getByText('Заявка на рассмотрении')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Подать заявку в организацию' })).toHaveCount(0);
  await page.close();
});

test('S-U-13. Не больше двух организаций', async ({ browser, request }) => {
  const admin = await pageAs(browser, 'admin');
  const third = await apiFrom<{ id: string }>(admin, 'POST', '/api/organizations', {
    name: `E2E третья организация ${Date.now()}`, description: 'Для проверки лимита организаций.', city: 'Тирасполь',
  });
  expect(third.status, JSON.stringify(third.body)).toBe(201);

  const user = await freshUser(request, 'orglimit');
  const { accessToken } = await loginApi(request, user.email, user.password);
  for (const [orgId, role] of [[ORG_ID, 'organizer'], [OTHER_ORG_ID, 'otherOrganizer']] as const) {
    const app = await call(request, accessToken, 'POST', `/api/organizations/${orgId}/apply`, { message: null });
    expect(app.status, JSON.stringify(app.body)).toBe(201);
    const organizer = await pageAs(browser, role);
    const ok = await apiFrom(organizer, 'POST', `/api/organizer/membership-applications/${app.body.id}/approve`, {});
    expect(ok.status, JSON.stringify(ok.body)).toBeLessThan(300);
  }
  const res = await call(request, accessToken, 'POST', `/api/organizations/${third.body.id}/apply`, { message: null });
  expect([400, 409]).toContain(res.status);
  const rows = await query<{ n: number }>(
    `SELECT COUNT(*) AS n FROM organization_members m JOIN users u ON u.id = m.user_id WHERE u.email = ?`, [user.email]);
  expect(Number(rows[0].n)).toBe(2);
});
