import { defineConfig, devices } from '@playwright/test';

// Проверка боевого сайта (smoke). Только чтение: тесты ничего не создают и не меняют на проде.
// Адрес сайта — PROD_URL (по умолчанию GitHub Pages), API находится сам по запросам страницы или задаётся PROD_API_URL.
// Подробности — e2e-prod/README.md.
const baseURL = (process.env.PROD_URL ?? 'https://tyulenchic.github.io/VolunteerFrontend/').replace(/\/?$/, '/');

export default defineConfig({
  testDir: './e2e-prod',
  // Бережём прод и его лимиты запросов: два потока, без параллели внутри файла.
  fullyParallel: false,
  workers: 2,
  forbidOnly: !!process.env.CI,
  // Сеть до прода бывает нестабильной: повтор отделяет сбой связи от настоящей поломки.
  retries: 2,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never', outputFolder: 'playwright-report-prod' }]] : [['list'], ['html', { open: 'on-failure', outputFolder: 'playwright-report-prod' }]],
  outputDir: 'test-results-prod',
  use: {
    baseURL,
    locale: 'ru-RU',
    timezoneId: 'Europe/Chisinau',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    // Телефон проверяем только на главных экранах (тесты с тегом @mobile).
    { name: 'mobile', use: { ...devices['Pixel 7'] }, grep: /@mobile/ },
  ],
});
