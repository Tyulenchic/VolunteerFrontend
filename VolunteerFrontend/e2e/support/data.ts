import { expect, type Page } from '@playwright/test';
import { query } from './db';
import { runId } from './env';
import { apiFrom } from './roles';
import { hoursFromNow } from './time';

// Подготовка данных через API от имени роли. Каждый тест создаёт свои записи с уникальным названием.

export const NO_SUCH_ID = '00000000-0000-4000-8000-000000000000';
export const ORG_ID = 'e2e00000-0000-4000-8000-0000000000a1';
export const OTHER_ORG_ID = 'e2e00000-0000-4000-8000-0000000000a2';
export const USER_ID = {
  admin: 'e2e00000-0000-4000-8000-000000000001',
  organizer: 'e2e00000-0000-4000-8000-000000000002',
  otherOrganizer: 'e2e00000-0000-4000-8000-000000000003',
  volunteer: 'e2e00000-0000-4000-8000-000000000004',
};

export type Ev = { id: string; status: string; title: string };

export type EventOpts = { max?: number | null; publish?: boolean; startsInHours?: number; endsInHours?: number; title?: string };

export function eventBody(o: EventOpts = {}) {
  return {
    title: o.title ?? `E2E экран ${runId()}${Math.floor(Math.random() * 1000)}`,
    description: 'Сценарий автотеста по экранам.', location: 'Тирасполь',
    startsAt: hoursFromNow(o.startsInHours ?? 24).toISOString(), endsAt: hoursFromNow(o.endsInHours ?? 27).toISOString(),
    maxParticipants: o.max ?? null, category: 'Social',
  };
}

/** Мероприятие организатора: черновик или опубликованное. */
export async function createEvent(organizer: Page, o: EventOpts = {}): Promise<Ev> {
  const res = await apiFrom<Ev>(organizer, 'POST', '/api/events', eventBody(o));
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  if (o.publish) expect((await apiFrom(organizer, 'POST', `/api/events/${res.body.id}/publish`)).status).toBe(204);
  return res.body;
}

export async function participationOf(email: string, eventId: string) {
  const rows = await query<{ id: string; status: string }>(
    `SELECT BIN_TO_UUID(p.id) AS id, p.status FROM participations p JOIN users u ON u.id = p.user_id
      WHERE u.email = ? AND p.event_id = UUID_TO_BIN(?)`, [email, eventId]);
  return rows[0];
}

/** Волонтёр подаёт заявку, организатор её одобряет. Возвращает id заявки. */
export async function applyAndApprove(organizer: Page, volunteer: Page, volunteerEmail: string, eventId: string): Promise<string> {
  expect((await apiFrom(volunteer, 'POST', `/api/events/${eventId}/apply`)).status).toBe(201);
  const p = await participationOf(volunteerEmail, eventId);
  const res = await apiFrom(organizer, 'POST', `/api/organizer/participations/${p.id}/approve`, { comment: null });
  expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
  return p.id;
}

/** Собирает JS-ошибки страницы. */
export function collectPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  return errors;
}
