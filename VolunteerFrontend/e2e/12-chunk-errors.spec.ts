import { expect, test, type Page } from '@playwright/test';

// Реестр FE-5: одна ErrorBoundary на весь сайт (main.tsx) и нет обработки vite:preloadError.
// После выкладки старые файлы assets/ удаляются: у открытой вкладки ленивый чанк страницы отвечает 404.
// Сбой подменяется только на сетевом уровне (page.route) для чанка страницы «Видео»; всё остальное — настоящий сайт и API.
// Прогон на собранном сайте (vite build + vite preview, E2E_BASE_URL): в dev-режиме чанков нет.

const VIDEOS_CHUNK = /\/assets\/VideosPage-[^/]+\.js$/;
const CRASH = 'Что-то пошло не так';

const goByHash = (page: Page, hash: string) => page.evaluate(h => { window.location.hash = h; }, hash);

async function openHome(page: Page) {
  await page.goto('/#/');
  await page.waitForLoadState('networkidle');
}

test('FE-5. Чанк страницы исчез после выкладки: вкладка один раз перезагружается и страница открывается', { tag: '@known-bug' }, async ({ page }) => {
  let missing = 1;
  await page.route(VIDEOS_CHUNK, route => (missing-- > 0
    ? route.fulfill({ status: 404, contentType: 'text/html', body: 'Not Found' })
    : route.continue()));
  let documentLoads = 0;
  page.on('load', () => { documentLoads++; });
  await openHome(page);
  const loadsBefore = documentLoads;

  await goByHash(page, '#/videos');

  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(CRASH), 'вместо страницы — общий экран ошибки').toHaveCount(0);
  expect(documentLoads - loadsBefore, 'ровно одна перезагрузка').toBe(1);
});

test('FE-5. Ошибка одной страницы не закрывает весь сайт и сбрасывается при переходе', { tag: '@known-bug' }, async ({ page }) => {
  await page.route(VIDEOS_CHUNK, route => route.fulfill({ status: 404, contentType: 'text/html', body: 'Not Found' }));
  await openHome(page);
  await expect(page.getByRole('navigation', { name: 'Основная навигация' })).toBeAttached();

  await goByHash(page, '#/videos');
  await page.waitForTimeout(3_000);
  await expect(page.getByRole('navigation', { name: 'Основная навигация' }), 'шапка сайта осталась на месте').toBeAttached();

  await goByHash(page, '#/news');
  await expect(page.getByText(CRASH), 'экран ошибки остался после перехода на другую страницу').toHaveCount(0, { timeout: 10_000 });
  await expect(page.getByRole('heading', { name: /Новости/ }).first()).toBeVisible();
});
