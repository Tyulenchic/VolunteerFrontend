import { execSync } from 'node:child_process';
import { expect, type APIRequestContext } from '@playwright/test';
import { issueEmailToken, query } from './db';
import { PASSWORD, runId } from './env';

// Прямые запросы к API без браузера: для подготовки данных и для проверок, где интерфейс не нужен.

/** Сбрасывает счётчики лимитов: кэш лимитера API (E2E_RESET_CMD) и неудачные попытки входа в БД. */
export async function resetLimits(): Promise<void> {
  if (process.env.E2E_RESET_CMD) execSync(process.env.E2E_RESET_CMD, { stdio: 'ignore' });
  await query('DELETE FROM auth_attempts');
}

let seq = 0;
/** Уникальный адрес для одноразового пользователя. */
export const uniqueEmail = (tag: string) => `e2e.${tag}.${runId()}${++seq}@example.com`;

/** Регистрирует и подтверждает нового волонтёра. Возвращает email и пароль. */
export async function freshUser(request: APIRequestContext, tag = 'tmp', password = PASSWORD) {
  const email = uniqueEmail(tag);
  const reg = await request.post('/api/auth/register', { data: { email, password, firstName: 'Тест', lastName: 'Временный', consentGiven: true } });
  expect(reg.status(), await reg.text()).toBe(202);
  const token = await issueEmailToken(email, 'confirm-email');
  const conf = await request.post('/api/auth/confirm-email', { data: { token } });
  expect(conf.status(), await conf.text()).toBeLessThan(300);
  return { email, password };
}

export type Tokens = { accessToken: string; refreshToken: string };

/** Вход через API. Возвращает токены. */
export async function loginApi(request: APIRequestContext, email: string, password = PASSWORD): Promise<Tokens> {
  const res = await request.post('/api/auth/login', { data: { email, password } });
  expect(res.status(), `вход ${email}: ${await res.text()}`).toBe(200);
  return res.json();
}

/** Запрос с access-токеном. */
export async function call(request: APIRequestContext, token: string | null, method: string, path: string, data?: unknown) {
  const res = await request.fetch(path, {
    method, data, headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const text = await res.text();
  let body: any = text;
  try { body = JSON.parse(text); } catch { /* не JSON */ }
  return { status: res.status(), body };
}
