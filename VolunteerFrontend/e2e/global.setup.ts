import { execSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { test as setup } from '@playwright/test';
import { closeDb, query } from './support/db';
import { USERS, storageStatePath, type Role } from './support/env';
import { loginViaUi } from './support/auth';

// 1) Приводим тестовую БД к известному состоянию: аккаунты ролей и организации из seed.mysql.sql.
// 2) Входим под каждой ролью и сохраняем сессию, чтобы тесты не тратили лимит API на вход (15 запросов за 3 минуты с IP).
//    Сохранённая сессия переиспользуется 12 часов: refresh-токен живёт 6 месяцев, приложение само обновляет access-токен.

const STATE_MAX_AGE_MS = 12 * 3_600_000;

setup('сид тестовой БД', async () => {
  // Необязательная команда сброса состояния API между прогонами, например очистка кэша лимитов:
  // E2E_RESET_CMD="php D:/VolunteerPHP/api/bin/console cache:pool:clear cache.app"
  if (process.env.E2E_RESET_CMD) execSync(process.env.E2E_RESET_CMD, { stdio: 'inherit' });
  await query(readFileSync('e2e/fixtures/seed.mysql.sql', 'utf8'));
  await closeDb();
});

for (const role of Object.keys(USERS) as Role[]) {
  setup(`вход: ${role}`, async ({ page }) => {
    const path = storageStatePath(role);
    if (existsSync(path) && Date.now() - statSync(path).mtimeMs < STATE_MAX_AGE_MS && !process.env.E2E_FRESH_LOGIN) {
      setup.skip(true, 'сессия уже сохранена');
    }
    await loginViaUi(page, USERS[role]);
    await page.context().storageState({ path });
  });
}
