// Тестовые аккаунты и доступ к одноразовой БД. Пароль общий для всех сидовых аккаунтов (e2e/fixtures/seed.mysql.sql).
export const PASSWORD = process.env.E2E_PASSWORD ?? 'E2eTest2026!';

export const USERS = {
  admin: 'e2e.admin@example.com',
  organizer: 'e2e.organizer@example.com',
  otherOrganizer: 'e2e.organizer2@example.com',
  volunteer: 'e2e.volunteer@example.com',
} as const;

export type Role = keyof typeof USERS;

export const ORGANIZATION_NAME = 'E2E Организация';

/** mysql://user:pass@host:port/db — только одноразовая тестовая база, никогда не общая и не боевая. */
export const DB_URL = process.env.E2E_DB_URL ?? 'mysql://e2e:e2e@127.0.0.1:3306/volunteer_e2e';

export const storageStatePath = (role: Role) => `e2e/.auth/${role}.json`;

/** Уникальный суффикс для данных одного прогона. */
export const runId = () => new Date().toISOString().replace(/\D/g, '').slice(2, 14);
