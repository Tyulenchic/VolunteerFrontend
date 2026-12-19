import { expect, type Page } from '@playwright/test';
import { PASSWORD } from './env';

/** Вход через форму /#/login. Ждёт ответ API и уход со страницы входа. */
export async function loginViaUi(page: Page, email: string, password = PASSWORD): Promise<void> {
  await page.goto('/#/login');
  await page.locator('#login-name').fill(email);
  await page.getByPlaceholder('••••••••').fill(password);
  const response = page.waitForResponse(r => r.url().includes('/api/auth/login') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Войти' }).click();
  expect((await response).status(), `вход ${email}`).toBe(200);
  await expect(page).not.toHaveURL(/#\/login/);
}

/** Ждёт запрос к API с нужным методом и путём (без query) и возвращает ответ. */
export function waitForApi(page: Page, method: string, path: RegExp) {
  return page.waitForResponse(r => r.request().method() === method && path.test(new URL(r.url()).pathname));
}
