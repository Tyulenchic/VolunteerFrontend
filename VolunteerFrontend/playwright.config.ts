import { defineConfig, devices } from '@playwright/test';

// Сквозные тесты против настоящего API (по умолчанию PHP API на http://127.0.0.1:8000 через прокси Vite).
// Адреса и доступ к тестовой БД задаются переменными окружения, см. e2e/README.md.
const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:3000';

export default defineConfig({
  testDir: './e2e',
  // e2e/11-deploy-csp (FE-1/FE-2) и e2e/12-chunk-errors (FE-5) имеют смысл только на собранном сайте (vite build + preview):
  // dev-сервер Vite сам вставляет inline-скрипты (CSP падает по своей причине) и не отдаёт чанки assets/ (подмена чанка
  // ничего не ловит). Поэтому они идут отдельным прогоном с E2E_DEPLOY_BUILD=1.
  // Тесты на известные, ещё не исправленные баги помечены тегом @known-bug (PROC-5): обычный прогон их исключает
  // (--grep-invert @known-bug), отдельный неблокирующий job в CI гоняет только их. После фикса тег снимается.
  testIgnore: process.env.E2E_DEPLOY_BUILD ? [] : ['**/11-deploy-csp.spec.ts', '**/12-chunk-errors.spec.ts'],
  // Сквозной сценарий и лимиты API на вход не допускают параллельного прогона.
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  // Testomat.io (реестр TEST-9): отчёт уходит в проект volunteerpmr, только если задан ключ TESTOMATIO.
  // Пакет @testomatio/reporter ставится в CI отдельно (npm i --no-save), в зависимостях проекта его нет.
  reporter: [
    ['list'],
    ['html', { open: process.env.CI ? 'never' : 'on-failure' }],
    ...(process.env.TESTOMATIO ? [['@testomatio/reporter/playwright', { apiKey: process.env.TESTOMATIO }] as const] : []),
  ],
  use: {
    baseURL,
    locale: 'ru-RU',
    timezoneId: 'Europe/Chisinau',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    { name: 'setup', testMatch: /global\.setup\.ts/ },
    { name: 'chromium', use: { ...devices['Desktop Chrome'] }, dependencies: ['setup'] },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    // В CI — собранный сайт (vite build + preview), как на хостинге: у dev-сервера первая загрузка страницы ждёт компиляции,
    // а пересборка зависимостей посреди прогона (новая ?v= у react) оставляла ленивую страницу пустой («Шаг 5»).
    // Пустой VITE_API_URL — API на том же адресе; preview берёт прокси /api из server.proxy. Локально — dev-сервер.
    : process.env.CI
      ? { command: 'VITE_API_URL= npx vite build && npx vite preview --port 3000 --strictPort', url: baseURL, reuseExistingServer: false, timeout: 240_000 }
      : { command: 'npm run dev', url: baseURL, reuseExistingServer: true, timeout: 120_000 },
});
