-- Базовые данные для e2e: по одному аккаунту на роль и организация организатора.
-- Только для одноразовой тестовой базы. Повторный запуск ничего не дублирует (фиксированные id).
-- Пароль всех аккаунтов: E2eTest2026!
SET NAMES utf8mb4;
SET @hash = '$2y$10$YZ5SjdsgPRf1oZd0OCIYgeciQwbXNdcnC0aTuQFinQpXisuDxu5SC';

INSERT INTO users (id, email, email_confirmed, password_hash, first_name, last_name, social_links, role, is_active, is_deleted, consent_given, created_at) VALUES
 (UUID_TO_BIN('e2e00000-0000-4000-8000-000000000001'), 'e2e.admin@example.com',      1, @hash, 'Админ',      'Тестовый', '[]', 'Admin',     1, 0, 1, UTC_TIMESTAMP()),
 (UUID_TO_BIN('e2e00000-0000-4000-8000-000000000002'), 'e2e.organizer@example.com',  1, @hash, 'Олег',       'Организатор', '[]', 'Organizer', 1, 0, 1, UTC_TIMESTAMP()),
 (UUID_TO_BIN('e2e00000-0000-4000-8000-000000000003'), 'e2e.organizer2@example.com', 1, @hash, 'Ольга',      'Чужая',    '[]', 'Organizer', 1, 0, 1, UTC_TIMESTAMP()),
 (UUID_TO_BIN('e2e00000-0000-4000-8000-000000000004'), 'e2e.volunteer@example.com',  1, @hash, 'Вера',       'Волонтёр', '[]', 'Volunteer', 1, 0, 1, UTC_TIMESTAMP())
ON DUPLICATE KEY UPDATE first_name = VALUES(first_name), last_name = VALUES(last_name), role = VALUES(role), email_confirmed = 1;

-- Аккаунты могли быть изменены прошлым прогоном (блокировка, смена пароля): возвращаем исходное состояние.
UPDATE users SET is_active = 1, password_hash = @hash, block_reason = NULL
 WHERE email IN ('e2e.admin@example.com', 'e2e.organizer@example.com', 'e2e.organizer2@example.com', 'e2e.volunteer@example.com');

INSERT IGNORE INTO organizations (id, name, name_key, description, city, level, categories, is_active, created_at) VALUES
 (UUID_TO_BIN('e2e00000-0000-4000-8000-0000000000a1'), 'E2E Организация', 'e2e организация', 'Организация для автотестов.', 'Тирасполь', 'Other', 0, 1, UTC_TIMESTAMP()),
 (UUID_TO_BIN('e2e00000-0000-4000-8000-0000000000a2'), 'E2E Другая организация', 'e2e другая организация', 'Чужая организация для проверки прав.', 'Бендеры', 'Other', 0, 1, UTC_TIMESTAMP());

INSERT IGNORE INTO organization_members (organization_id, user_id, role, joined_at) VALUES
 (UUID_TO_BIN('e2e00000-0000-4000-8000-0000000000a1'), UUID_TO_BIN('e2e00000-0000-4000-8000-000000000002'), 'Organizer', UTC_TIMESTAMP()),
 (UUID_TO_BIN('e2e00000-0000-4000-8000-0000000000a2'), UUID_TO_BIN('e2e00000-0000-4000-8000-000000000003'), 'Organizer', UTC_TIMESTAMP());

-- Неудачные попытки входа прошлых прогонов не должны включать защиту от перебора.
DELETE FROM auth_attempts;
