# VOLUNTEER PMR — статус реестра находок до релиза

Источник: единый реестр от 17.12.2026 (сообщение Ани в чате проекта). Обновлено: 19.12.2026, 23:00.

Статусы: **OPEN** / **FIXED** (только с тестом: падал до, проходит после) / **DEFERRED** (с причиной).
Владельцы: PHP = volunteer-pmr-api, FE = VolunteerFrontend, TEST = тесты, PROC = процесс/CI, CONTRACT = оба.
Порядок: P0 → P1 → P2 → P3 → P4, внутри PROC первым. Чужие пункты не чиним: пишем «CROSS-PROJECT: <id> <что нужно>».

## 1. Процесс и доверие (PROC)

| ID | P | Владелец | Статус | Суть | Ссылки |
|---|---|---|---|---|---|
| PROC-1 | P0 | PROC/PHP | FIXED | CI на PR для PHP (PHPUnit на одноразовой MySQL) | [api#5](https://github.com/Tyulenchic/volunteer-pmr-api/pull/5) |
| PROC-2 | P0 | PROC/PHP | FIXED | failOnSkipped + VOLUNTEER_TEST_DB | [api#4](https://github.com/Tyulenchic/volunteer-pmr-api/pull/4) |
| PROC-3 | P0 | PROC/FE | FIXED | CI на PR для фронта: npm ci, test, typecheck, lint, build на pull_request и push в main | [#5](https://github.com/Tyulenchic/VolunteerFrontend/pull/5) + [#12](https://github.com/Tyulenchic/VolunteerFrontend/pull/12); прогон на PR: [50531464887](https://github.com/Tyulenchic/VolunteerFrontend/actions/runs/50531464887) (299 passed, 0 skipped); main после merge: [50532181641](https://github.com/Tyulenchic/VolunteerFrontend/actions/runs/50532181641) |
| PROC-4 | P0 | PROC/FE | FIXED | e2e CI разблокирован: секрет API_REPO_TOKEN есть, e2e идёт на PR | прогон на #8: [50437227863](https://github.com/Tyulenchic/VolunteerFrontend/actions/runs/50437227863) (main: 179 passed, 1 flaky) |
| PROC-5 | P0 | TEST | FIXED | Намеренно красные отделены: в main только зелёные, красные в draft known-bugs | зелёные: [#13](https://github.com/Tyulenchic/VolunteerFrontend/pull/13); known-bugs (не сливать): [#14](https://github.com/Tyulenchic/VolunteerFrontend/pull/14) |
| PROC-6 | P1 | PROC | OPEN | Синхронизировать main и локальную копию (в т.ч. unpublish/restore в main). Блокер релиза, вне треда фронта | |
| PROC-7 | P1 | TEST | OPEN | Свести метрики vi.spyOn (точный запрос, список файлов, критерий «фейковый тест») | файла PROC-7-vi-spyOn-metrics.md в PR #8 нет |
| PROC-8 | P0 | PROC/FE | FIXED | Флейк Vitest «window is not defined» (3 из 6 прогонов): компоненты не размонтировались, таймер счётчиков админки срабатывал после jsdom | [#5](https://github.com/Tyulenchic/VolunteerFrontend/pull/5) + [#12](https://github.com/Tyulenchic/VolunteerFrontend/pull/12): 12 из 12 прогонов зелёные; тест `src/utils/adminCountersEvent.test.ts` |
| PROC-9 | P1 | PROC/FE | OPEN | Тесты зависят от часового пояса машины (TZ). В релиз или после — решает Аня; если в релиз, зафиксировать TZ в конфиге Vitest или мокать Date до merge | PR [#6](https://github.com/Tyulenchic/VolunteerFrontend/pull/6) (draft) |

## 2. PHP backend (PHP)

| ID | P | Статус | Суть | Ссылки |
|---|---|---|---|---|
| PHP-1 | P0 | FIXED | Публичный кэш не сбрасывался | [api#6](https://github.com/Tyulenchic/volunteer-pmr-api/pull/6) |
| PHP-2 | P0 | FIXED | forgot-password enumeration: всегда 204 | [api#7](https://github.com/Tyulenchic/volunteer-pmr-api/pull/7) |
| PHP-3 | P0 | FIXED | Аудит не сбрасывает и не закрывает EntityManager | [api#8](https://github.com/Tyulenchic/volunteer-pmr-api/pull/8) |
| PHP-4 | P1 | OPEN | Idempotency: повторная заявка → 409. Не FIXED до merge | draft PR [api#9](https://github.com/Tyulenchic/volunteer-pmr-api/pull/9) |
| PHP-5 | P1 | OPEN | HTTP-тест на 409 UniqueConstraintViolation. Не FIXED до merge | draft PR [api#10](https://github.com/Tyulenchic/volunteer-pmr-api/pull/10) |
| PHP-6 | P2 | OPEN | ORM\Version только у 3 из 52 сущностей | |
| PHP-7 | P2 | OPEN | MAX_TAKE в трёх местах, пустой блок ленты. Не FIXED до merge | draft PR [api#11](https://github.com/Tyulenchic/volunteer-pmr-api/pull/11) |
| PHP-8 | P2 | OPEN | Формат 400/429 без code/traceId (BREAKING, вместе с фронтом). Не FIXED до merge | draft PR [api#12](https://github.com/Tyulenchic/volunteer-pmr-api/pull/12) |
| PHP-9 | P2 | FIXED | Refresh: потерянный ответ | [api#13](https://github.com/Tyulenchic/volunteer-pmr-api/pull/13) |
| PHP-10 | P3 | OPEN | UserImportService отдаёт имена индексов/колонок | |
| PHP-11 | P3 | OPEN | Нет аудита для return-to-pending / reject-approved / revoke-attendance | |

## 3. Frontend (FE)

| ID | P | Статус | Суть | Ссылки / тест |
|---|---|---|---|---|
| FE-1 | P0 | OPEN | CSP ломает inline-скрипт темы. CROSS-PROJECT: PHP .htaccess. Блокер релиза | красный e2e в [#14](https://github.com/Tyulenchic/VolunteerFrontend/pull/14) |
| FE-2 | P0 | OPEN | CSP media-src блокирует чужие mp4. CROSS-PROJECT: PHP .htaccess. Блокер релиза | красный e2e в [#14](https://github.com/Tyulenchic/VolunteerFrontend/pull/14) |
| FE-3 | P0 | OPEN | Афиша и новости берут только 100 записей. Блокер релиза | красные тесты в [#14](https://github.com/Tyulenchic/VolunteerFrontend/pull/14) |
| FE-4 | P0 | OPEN | getMe() результат выбрасывается. Исправлено в PR, не в main | draft PR [#9](https://github.com/Tyulenchic/VolunteerFrontend/pull/9): ревью MERGE AFTER FIX, ждёт правок автора |
| FE-5 | P0 | OPEN | Одна граница ошибок + нет обработки vite:preloadError. Исправлено в PR, не в main | draft PR [#10](https://github.com/Tyulenchic/VolunteerFrontend/pull/10), [#11](https://github.com/Tyulenchic/VolunteerFrontend/pull/11): ревью MERGE AFTER FIX, ждут правок автора |
| FE-6 | P1 | OPEN | catch ставит пустой список вместо ошибки | красные тесты в [#14](https://github.com/Tyulenchic/VolunteerFrontend/pull/14) |
| FE-7 | P1 | OPEN | MyFeedPage: подача и перечитывание в одном try | красные тесты в [#14](https://github.com/Tyulenchic/VolunteerFrontend/pull/14) |
| FE-8 | P1 | OPEN | MyFeedPage: e.message на экране | красные тесты в [#14](https://github.com/Tyulenchic/VolunteerFrontend/pull/14) |
| FE-9 | P1 | OPEN | «Мои заявки» не загрузились → снова «Подать» | красные тесты в [#14](https://github.com/Tyulenchic/VolunteerFrontend/pull/14) |
| FE-10 | P1 | OPEN | useProfileEvents: 4xx и успех кэшируются навсегда | красные тесты в [#14](https://github.com/Tyulenchic/VolunteerFrontend/pull/14) |
| FE-11 | P2 | OPEN | Нет busy (двойные действия) | красные тесты в [#14](https://github.com/Tyulenchic/VolunteerFrontend/pull/14) |
| FE-12 | P2 | OPEN | Гонки без useLatestRequest/AbortController | красный тест в [#14](https://github.com/Tyulenchic/VolunteerFrontend/pull/14) |
| FE-13 | P2 | OPEN | e.message без mapApiError; мёртвый VideoCarousel | красные тесты в [#14](https://github.com/Tyulenchic/VolunteerFrontend/pull/14) |
| FE-14 | P2 | OPEN | Формы копируют пропсы в state (мигание) | |
| FE-15 | P2 | OPEN | 3 eslint-disable | |
| FE-16 | P2 | OPEN | Ссылки из данных без проверки схемы (safeHref) | красные тесты в [#14](https://github.com/Tyulenchic/VolunteerFrontend/pull/14) |
| FE-17 | P2 | OPEN | Истечение сессии посреди формы | |
| FE-18 | P2 | OPEN | 403 глобально не обрабатывается | |
| FE-19 | P2 | OPEN | null в данных роняет рендер | зелёный тест сценария 10 в [#13](https://github.com/Tyulenchic/VolunteerFrontend/pull/13) (только афиша) |
| FE-20 | P2 | OPEN | Пагинация >100 в других местах | красный тест в [#14](https://github.com/Tyulenchic/VolunteerFrontend/pull/14) |
| FE-21 | P2 | OPEN | Недогрузка в EventFormModal/AdminOrganizationsPage (см. PHP-7) | |
| FE-22 | P3 | OPEN | setState в useEffect (75 срабатываний) | |
| FE-23 | P3 | OPEN | Доступность форм | красные тесты в [#14](https://github.com/Tyulenchic/VolunteerFrontend/pull/14) |
| FE-24 | P3 | OPEN | vh вместо dvh | |
| FE-25 | P3 | OPEN | Нет общего правила overflow-wrap | |
| FE-26 | P3 | OPEN | null в контактах / «null null» | |
| FE-27 | P3 | OPEN | Устаревшие данные без индикатора | |
| FE-28 | P3 | OPEN | Зависший «Поиск…» | красные тесты в [#14](https://github.com/Tyulenchic/VolunteerFrontend/pull/14) |
| FE-29 | P4 | OPEN | Modal h3 без min-w-0/break-words | |
| FE-30 | P4 | OPEN | Таблица WordPressMigrationSection уезжает вбок | |
| FE-31 | P4 | OPEN | Ошибка «Показать ещё» заменяет весь список | красные тесты в [#14](https://github.com/Tyulenchic/VolunteerFrontend/pull/14) |
| FE-32 | P4 | OPEN | Input min-w-[220px] | |
| FE-33 | P4 | OPEN | target="_blank" без rel (свой сайт) | |
| FE-34 | P3 | OPEN | Бандл (не блокер) | |
| FE-35 | P1 | OPEN | Массовое одобрение последней неполной страницы: при 200 ожидающих запрос уходит с skip=200, экран показывает «Нет заявок», пагинации нет | красный тест `AdminParticipationsPage.bulk.test.tsx` в [#14](https://github.com/Tyulenchic/VolunteerFrontend/pull/14) |

## 4. Тесты (TEST)

| ID | P | Статус | Суть | Ссылки |
|---|---|---|---|---|
| TEST-1 | P0 | FIXED | См. PROC-2 | [api#4](https://github.com/Tyulenchic/volunteer-pmr-api/pull/4) |
| TEST-2 | P0 | FIXED | См. PROC-5 | [#13](https://github.com/Tyulenchic/VolunteerFrontend/pull/13), [#14](https://github.com/Tyulenchic/VolunteerFrontend/pull/14) |
| TEST-3 | P1 | FIXED | 10 опасных сценариев покрыты тестами (зелёные в #13, красные на баги в #14); параллельные apply/approve и IDOR против PHP — TEST-7/8 | [#13](https://github.com/Tyulenchic/VolunteerFrontend/pull/13), [#14](https://github.com/Tyulenchic/VolunteerFrontend/pull/14), [api#3](https://github.com/Tyulenchic/volunteer-pmr-api/pull/3) |
| TEST-4 | P1 | FIXED | Моки API переписаны на FakeServer + модель PHP. Исключение: EventFormModal.test.tsx остался на моках, переписанная версия из #7 флейкала (2 из 9 прогонов) | [#13](https://github.com/Tyulenchic/VolunteerFrontend/pull/13) |
| TEST-5 | P1 | DEFERRED | BookletCard.test закрепляет пустой экран при ошибке. Причина: переписать вместе с фиксом FE-6 | |
| TEST-6 | P2 | FIXED | 500/403/таймаут через page.route на ключевых экранах (e2e) | [#13](https://github.com/Tyulenchic/VolunteerFrontend/pull/13) (e2e/10-faults-key-screens.spec.ts) |
| TEST-7 | P2 | FIXED | Гонки против реального PHP (RealConcurrencyTest) | [api#3](https://github.com/Tyulenchic/volunteer-pmr-api/pull/3) |
| TEST-8 | P2 | FIXED | IDOR: чужие досье и книжки (ForeignIdAccessTest) | [api#3](https://github.com/Tyulenchic/volunteer-pmr-api/pull/3) |
| TEST-9 | P3 | OPEN | Testomat.io / Qase: решение. Отчёт Testomat.io подключён при заданном TESTOMATIO | |

## 5. Кросс-проектные (CONTRACT)

| ID | P | Статус | Суть |
|---|---|---|---|
| CONTRACT-1 | P0 | OPEN | CSP (FE-1, FE-2): PHP .htaccess + FE index.html. Блокер релиза |
| CONTRACT-2 | P0 | OPEN | forgot-password (PHP-2): проверить, как фронт разбирает 404 |
| CONTRACT-3 | P0 | OPEN | Пагинация >100 (FE-3): режет ли PHP take |
| CONTRACT-4 | P2 | OPEN | Формат 400/429 (PHP-8): BREAKING, менять вместе. Не FIXED до merge draft PR [api#12](https://github.com/Tyulenchic/volunteer-pmr-api/pull/12) |
| CONTRACT-5 | P2 | OPEN | Refresh / потерянный ответ (PHP-9): single-flight на фронте |
| CONTRACT-6 | P2 | OPEN | Version + expectedVersion (PHP-6) |
| CONTRACT-7 | P2 | OPEN | XSS ссылки (FE-16): проверка и в API |

## 6. Новые находки (NEW)

| ID | P | Владелец | Статус | Суть | Где / что сделать |
|---|---|---|---|---|---|
| NEW-23 | P2 | PHP | OPEN | makeOrganizer: аудит пишется после действия (вне его транзакции) | Записать аудит внутри транзакции действия, как для критичных в PHP-3. Оговорка: проверить, что tryLog изолирует saveChanges; если нет — P1 |
| NEW-24 | P2 | FE (автор FE-4) | OPEN | Гонка старого ответа: периодический getMe(), ушедший до «Сохранить», приходит после refreshUser() и затирает свежий профиль | AuthContext.tsx verify() vs refreshUser() (ветка fix/fe-4-getme). Применять ответ verify, только если после его старта не было более нового setUser. Тест: hold /api/users/me → refreshUser → release → профиль новый |
| NEW-25 | P3 | FE (автор FE-5) | OPEN | «Попробовать снова» после сбоя ленивого чанка бесполезна: React.lazy кэширует отклонённый import | ErrorBoundary.tsx retry (ветка fix/fe-5-error-boundary). Для ChunkLoadError показывать «Обновить страницу» или делать reload. Тест: lazy с rejected import → reload |
| NEW-26 | P2 | FE (автор FE-5) | OPEN | Окно защиты от цикла vite:preloadError всего 10 с: на медленной сети возможна перезагрузка по кругу | preloadError.ts PRELOAD_RELOAD_WINDOW_MS (ветка fix/fe-5-preload-error). Окно ≥ 60 с или одна перезагрузка на чанк/версию за сессию. Тест: второй сбой через 15 с не перезагружает |
| NEW-27 | P0 | PROC/FE | OPEN | Сборка на GitHub Pages ходит в API по адресу `https://localhost:7227` (порт C# API на машине разработчика): у посетителей запросы не проходят, и это C#, а не PHP. Проверено 19.12 по запросам открытой страницы | Задать переменную репозитория VITE_API_URL = публичный https-адрес PHP API и пересобрать. Если боевой сайт не Pages (FTP), проверить там |
