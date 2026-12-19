# E2E-тесты (Playwright)

Сквозные тесты гоняют настоящий фронтенд против настоящего PHP API (`volunteer-pmr-api`) и одноразовой базы MySQL.
Сценарии описаны в документе «VolunteerPMR — поведение системы и сценарии e2e-тестов»: шаги раздела 4 — это
`01-full-journey.spec.ts`, обход экранов N-01 — `02-screens.spec.ts`, остальные сценарии раздела 5 — `03-negative.spec.ts`.
Сценарии по экранам из раздела 7 (ID S-A, S-P, S-U, S-O, S-D) — файлы `04-auth-screens` … `08-admin-screens`.

Тесты `04`–`08` перед каждым шагом сбрасывают лимиты API и его серверный кэш публичных списков командой `E2E_RESET_CMD`.
Без неё часть проверок может упереться в 429 или увидеть устаревший ответ (кэш живёт `PUBLIC_CACHE_SECONDS`, 20 с).

## Что нужно

- Node.js 20+ и `npm ci` в этой папке; браузер: `npx playwright install chromium`.
- PHP API, запущенный локально на `http://127.0.0.1:8000` (как для `npm run dev`).
- **Отдельная** база MySQL для тестов. Тесты пишут в неё сидовые аккаунты и свои мероприятия. Никогда не указывайте
  общую или боевую базу.

## Запуск

```powershell
# 1. API на тестовой базе (в каталоге API, в .env.local: DATABASE_URL=mysql://…/volunteer_e2e)
php bin/console doctrine:migrations:migrate --no-interaction
php -S 127.0.0.1:8000 -t public

# 2. Тесты (в этой папке). Vite-сервер на :3000 поднимется сам, если ещё не запущен.
$env:E2E_DB_URL = "mysql://root:пароль@127.0.0.1:3306/volunteer_e2e"
$env:E2E_RESET_CMD = "php D:/VolunteerPHP/api/bin/console cache:pool:clear cache.app"
npm run e2e            # все тесты
npm run e2e:ui         # интерактивный режим
npm run e2e:report     # HTML-отчёт последнего прогона
```

## Переменные окружения

| Переменная | По умолчанию | Назначение |
| --- | --- | --- |
| `E2E_DB_URL` | `mysql://e2e:e2e@127.0.0.1:3306/volunteer_e2e` | доступ к тестовой БД (сид, проверки состояния, токены писем) |
| `E2E_BASE_URL` | `http://localhost:3000` | адрес фронтенда; если задан, Vite не запускается |
| `E2E_DEPLOY_BUILD` | — | `1` включает `e2e/11-deploy-csp.spec.ts` (FE-1/FE-2); запускать только на собранном сайте (`VITE_API_URL= npx vite build` + `npx vite preview --port 4173`, `E2E_BASE_URL=http://localhost:4173`) |
| `E2E_RESET_CMD` | — | команда перед прогоном; удобно сбрасывать кэш лимитов API (15 входов за 3 минуты с IP) |
| `E2E_FRESH_LOGIN` | — | `1` — заново войти под всеми ролями, не используя сохранённые сессии |

## Как устроено

- `global.setup.ts` применяет `fixtures/seed.mysql.sql` (админ, два организатора, волонтёр, две организации; пароль
  `E2eTest2026!`) и сохраняет сессию каждой роли в `e2e/.auth/` (не коммитится).
- Письма не отправляются: API хранит в БД только хэш токена и стирает тело письма после отправки. Поэтому тест сам
  выпускает токен для ссылки из письма и записывает его хэш в `email_confirmation_tokens` / `password_reset_tokens`
  (`support/db.ts`, `issueEmailToken`).
- Мероприятие сквозного сценария создаётся с началом «час назад» и концом «через 3 часа»: его можно опубликовать,
  подать заявку и сразу завершить.
- В GitHub Actions тесты запускаются на каждый PR (`.github/workflows/e2e.yml`). Нужен секрет `API_REPO_TOKEN`
  с доступом на чтение к `volunteer-pmr-api`. Отчёт и трейсы падений — в артефакте `playwright-report`.

## Известные баги: тег `@known-bug` (реестр PROC-5)

Тест на известный, ещё не исправленный баг помечается `{ tag: '@known-bug' }`, в имени — ID пункта реестра (`FE-1`, `FE-3 / V-01`, `Пр.22 / F-01` и т.д.).

- обычный прогон: `npx playwright test --grep-invert @known-bug` — должен быть зелёным;
- известные баги: `npx playwright test --grep @known-bug` — красные по задумке;
- FE-1/FE-2 (`11-deploy-csp`) и FE-5 (`12-chunk-errors`) — только на собранном сайте: `VITE_API_URL= npx vite build`, `npx vite preview --port 4173`, затем `E2E_DEPLOY_BUILD=1 E2E_FRESH_LOGIN=1 E2E_BASE_URL=http://localhost:4173 npx playwright test e2e/11-deploy-csp.spec.ts e2e/12-chunk-errors.spec.ts`.

В CI (`.github/workflows/e2e.yml`) это два job: `e2e (main)` блокирующий и `e2e (known-bugs)` неблокирующий. После фикса бага тег снимается, и тест переходит в основной набор.
