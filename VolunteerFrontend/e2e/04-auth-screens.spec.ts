import { expect, test, type Page } from '@playwright/test';
import { waitForApi } from './support/auth';
import { call, freshUser, loginApi, resetLimits, uniqueEmail } from './support/api';
import { closeDb, issueEmailToken, query } from './support/db';
import { PASSWORD, USERS } from './support/env';
import { closeRolePages, pageAs } from './support/roles';

// Раздел 7.1 документа: экраны входа, регистрации, подтверждения email и сброса пароля.
// Все тесты, кроме S-A-02, работают с гостем или с одноразовым пользователем, чтобы не трогать сессии ролей.

test.beforeEach(async () => { await resetLimits(); });
test.afterEach(async () => { await closeRolePages(); });
test.afterAll(async () => { await closeDb(); });

/** Считает запросы к API, путь которых подходит под шаблон. */
function countRequests(page: Page, path: RegExp) {
  const seen: string[] = [];
  page.on('request', r => { if (path.test(new URL(r.url()).pathname)) seen.push(r.url()); });
  return seen;
}

const userCount = async (email: string) =>
  (await query<{ n: number }>('SELECT COUNT(*) AS n FROM users WHERE email = ?', [email]))[0].n;

async function fillRegister(page: Page, o: { email: string; password?: string; confirm?: string; consent?: boolean }) {
  await page.goto('/#/register');
  await page.getByPlaceholder('your@email.com', { exact: true }).fill(o.email);
  await page.getByPlaceholder('••••••••').nth(0).fill(o.password ?? PASSWORD);
  await page.getByPlaceholder('••••••••').nth(1).fill(o.confirm ?? o.password ?? PASSWORD);
  if (o.consent ?? true) await page.getByRole('checkbox').check();
}

test('S-A-01. Вход с пустыми полями: запрос не уходит', async ({ page }) => {
  const sent = countRequests(page, /\/api\/auth\/login$/);
  await page.goto('/#/login');
  await page.getByRole('button', { name: 'Войти' }).click();
  expect(await page.locator('#login-name').evaluate((el: HTMLInputElement) => el.validity.valueMissing)).toBe(true);
  await page.waitForTimeout(500);
  expect(sent).toHaveLength(0);
  await expect(page).toHaveURL(/#\/login/);
});

test('S-A-02. Вошедший пользователь уходит со страниц входа и регистрации', async ({ browser }) => {
  const volunteer = await pageAs(browser, 'volunteer');
  for (const route of ['/#/login', '/#/register']) {
    await volunteer.goto(route);
    await expect(volunteer).not.toHaveURL(/#\/(login|register)/);
  }
});

test('S-A-04. Регистрация: пароли не совпадают', async ({ page }) => {
  const sent = countRequests(page, /\/api\/auth\/register$/);
  await fillRegister(page, { email: uniqueEmail('mismatch'), confirm: 'ДругойПароль2026!' });
  await page.getByRole('button', { name: 'Создать аккаунт' }).click();
  await expect(page.getByText('Пароли не совпадают')).toBeVisible();
  expect(sent).toHaveLength(0);
});

test('S-A-05. Регистрация без согласия', async ({ page }) => {
  const sent = countRequests(page, /\/api\/auth\/register$/);
  await fillRegister(page, { email: uniqueEmail('noconsent'), consent: false });
  await page.getByRole('button', { name: 'Создать аккаунт' }).click();
  await expect(page.getByText('Необходимо согласие')).toBeVisible();
  expect(sent).toHaveLength(0);
});

test('S-A-06. Регистрация с распространённым паролем: API 400, пользователь не создан', async ({ page }) => {
  const email = uniqueEmail('weak');
  await fillRegister(page, { email, password: '12345678' });
  const register = waitForApi(page, 'POST', /\/api\/auth\/register$/);
  await page.getByRole('button', { name: 'Создать аккаунт' }).click();
  expect((await register).status()).toBe(400);
  await expect(page.getByRole('heading', { name: 'Проверьте почту' })).toHaveCount(0);
  expect(await userCount(email)).toBe(0);
});

test('S-A-07. Регистрация: email без @ не проходит проверку браузера', async ({ page }) => {
  const sent = countRequests(page, /\/api\/auth\/register$/);
  await fillRegister(page, { email: 'not-an-email' });
  await page.getByRole('button', { name: 'Создать аккаунт' }).click();
  const email = page.getByPlaceholder('your@email.com', { exact: true });
  expect(await email.evaluate((el: HTMLInputElement) => el.validity.typeMismatch)).toBe(true);
  await page.waitForTimeout(500);
  expect(sent).toHaveLength(0);
});

test('S-A-08. Подтверждение email с неверным токеном', async ({ page }) => {
  await page.goto('/#/confirm-email?token=definitely-not-a-valid-token');
  const confirm = waitForApi(page, 'POST', /\/api\/auth\/confirm-email$/);
  await page.getByRole('button', { name: 'Подтвердить email' }).click();
  expect((await confirm).status()).toBe(400);
  await expect(page.getByRole('heading', { name: 'Ссылка недействительна или устарела' })).toBeVisible();
});

test('S-A-09. Повторное подтверждение той же ссылкой', async ({ page, request }) => {
  const email = uniqueEmail('twice');
  expect((await request.post('/api/auth/register', { data: { email, password: PASSWORD, consentGiven: true } })).status()).toBe(202);
  const token = await issueEmailToken(email, 'confirm-email');
  expect((await request.post('/api/auth/confirm-email', { data: { token } })).status()).toBeLessThan(300);

  await page.goto(`/#/confirm-email?token=${token}`);
  const confirm = waitForApi(page, 'POST', /\/api\/auth\/confirm-email$/);
  await page.getByRole('button', { name: 'Подтвердить email' }).click();
  expect((await confirm).status()).toBe(400);
  await expect(page.getByRole('heading', { name: 'Ссылка недействительна или устарела' })).toBeVisible();
  const rows = await query<{ c: number }>('SELECT email_confirmed AS c FROM users WHERE email = ?', [email]);
  expect(Number(rows[0].c)).toBe(1);
});

test('S-A-10. Подтверждение без токена в ссылке', async ({ page }) => {
  const sent = countRequests(page, /\/api\/auth\/confirm-email$/);
  await page.goto('/#/confirm-email');
  await expect(page.getByRole('heading', { name: 'Ссылка недействительна', exact: true })).toBeVisible();
  expect(sent).toHaveLength(0);
});

// Расхождение с ожиданием из документа: API сознательно отвечает 404 «Пользователя с такой почтой не существует»
// (AuthService::sendPasswordReset), то есть по этой форме можно узнать, зарегистрирован ли адрес.
// Тест фиксирует фактическое поведение. Если ответ сделают одинаковым (204), поменяйте ожидание.
test('S-A-11. Сброс пароля для несуществующего email', async ({ page }) => {
  await page.goto('/#/forgot-password');
  await page.getByPlaceholder('your@email.com').fill(uniqueEmail('nobody'));
  const forgot = waitForApi(page, 'POST', /\/api\/auth\/forgot-password$/);
  await page.getByRole('button', { name: 'Отправить ссылку' }).click();
  expect((await forgot).status()).toBe(404);
  await expect(page.getByText('Пользователя с такой почтой не существует')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Проверьте почту' })).toHaveCount(0);
});

test('S-A-12. Сброс пароля: новый пароль работает, старый нет', async ({ page, request }) => {
  const user = await freshUser(request, 'reset');
  await page.goto('/#/forgot-password');
  await page.getByPlaceholder('your@email.com').fill(user.email);
  const forgot = waitForApi(page, 'POST', /\/api\/auth\/forgot-password$/);
  await page.getByRole('button', { name: 'Отправить ссылку' }).click();
  expect((await forgot).status()).toBe(204);

  const token = await issueEmailToken(user.email, 'reset-password');
  const newPassword = 'NewE2ePass2026!';
  await page.goto(`/#/reset-password?token=${token}`);
  await page.getByPlaceholder('Минимум 8 символов').fill(newPassword);
  await page.getByPlaceholder('••••••••').fill(newPassword);
  const reset = waitForApi(page, 'POST', /\/api\/auth\/reset-password$/);
  await page.getByRole('button', { name: 'Установить пароль' }).click();
  expect((await reset).status()).toBe(204);
  await expect(page).toHaveURL(/#\/login/);

  await loginApi(request, user.email, newPassword);
  expect((await request.post('/api/auth/login', { data: { email: user.email, password: user.password } })).status()).toBe(401);
});

test('S-A-13. Сброс пароля: пароли не совпадают', async ({ page }) => {
  const sent = countRequests(page, /\/api\/auth\/reset-password$/);
  await page.goto('/#/reset-password?token=some-token');
  await page.getByPlaceholder('Минимум 8 символов').fill('NewE2ePass2026!');
  await page.getByPlaceholder('••••••••').fill('OtherE2ePass2026!');
  await page.getByRole('button', { name: 'Установить пароль' }).click();
  await expect(page.getByText('Пароли не совпадают')).toBeVisible();
  expect(sent).toHaveLength(0);
});

test('S-A-14. Сброс пароля с неверным токеном', async ({ page }) => {
  await page.goto('/#/reset-password?token=definitely-not-a-valid-token');
  await page.getByPlaceholder('Минимум 8 символов').fill('NewE2ePass2026!');
  await page.getByPlaceholder('••••••••').fill('NewE2ePass2026!');
  const reset = waitForApi(page, 'POST', /\/api\/auth\/reset-password$/);
  await page.getByRole('button', { name: 'Установить пароль' }).click();
  expect((await reset).status()).toBe(400);
  await expect(page.getByRole('link', { name: 'Запросить новую ссылку' })).toBeVisible();
});

test('S-A-15. Повторное письмо: одинаковый ответ для чужого и подтверждённого адреса', async ({ request }) => {
  for (const email of [uniqueEmail('ghost'), USERS.volunteer]) {
    const res = await request.post('/api/auth/resend-confirmation', { data: { email } });
    expect(res.status(), email).toBe(204);
  }
});

test('S-A-16. Выход из аккаунта', async ({ page, request }) => {
  const user = await freshUser(request, 'logout');
  await page.goto('/#/login');
  await page.locator('#login-name').fill(user.email);
  await page.getByPlaceholder('••••••••').fill(user.password);
  await page.getByRole('button', { name: 'Войти' }).click();
  await expect(page).not.toHaveURL(/#\/login/);

  const logout = waitForApi(page, 'POST', /\/api\/auth\/logout$/);
  await page.getByRole('button', { name: 'Выйти' }).first().click();
  expect((await logout).status()).toBeLessThan(300);
  expect(await page.evaluate(() => localStorage.getItem('refreshToken'))).toBeNull();
  await page.goto('/#/profile');
  await expect(page).toHaveURL(/#\/login/);
});

test('S-A-17. Вход заблокированного пользователя отклоняется', async ({ request }) => {
  const user = await freshUser(request, 'blocked');
  await query('UPDATE users SET is_active = 0 WHERE email = ?', [user.email]);
  const res = await call(request, null, 'POST', '/api/auth/login', { email: user.email, password: user.password });
  expect([401, 403]).toContain(res.status);
});
