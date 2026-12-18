import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeServer, type RouteResult } from "../../test/fakeServer";
import { php403, php500, phpError, phpEvent, type PhpEvent } from "../../test/phpBackend";
import { enrichEvents } from "./useProfileEvents";

/**
 * Реестр FE-10: кэш карточек мероприятий в ленте профиля (useProfileEvents → enrichEvents).
 * Ответ GET /api/events/{id} запоминается до перезагрузки страницы: и отказ (→ карточка «недоступна», без ссылки), и успех.
 * Ожидание по DoD: временный отказ (401/403, а также 5xx/сеть) не запоминается — следующий вход в профиль спрашивает снова;
 * успешный ответ живёт ограниченное время (TTL) — правки мероприятия видны без перезагрузки. 404 (архив) запоминать можно.
 * ProfileView показывает карточку с isAvailable === false без ссылки и фото — поэтому проверяется именно это поле.
 * Кэш общий на модуль, поэтому у каждого теста своё мероприятие.
 */

let server: FakeServer;
let seq = 100;
let db: Map<string, PhpEvent>;
let next: RouteResult[];

beforeEach(() => {
  server = new FakeServer();
  db = new Map();
  next = [];
  server.routes.set("GET /api/events/:id", ({ path }) => next.shift() ?? (db.has(path.id) ? { status: 200, data: db.get(path.id) } : phpError(404, "Мероприятие не найдено.", "EventNotFound")));
});
afterEach(() => { vi.useRealTimers(); });

/** Мероприятие в «базе» и строка профиля без подробностей (их дополняет enrichEvents). */
function fresh(over: Partial<PhpEvent> = {}) {
  const e = phpEvent(++seq, { location: "Тирасполь, набережная", ...over });
  db.set(e.id, e);
  return { event: e, row: [{ eventId: e.id, title: e.title, startsAt: e.startsAt }] };
}

const visit = async (row: { eventId: string; title: string; startsAt: string }[]) => (await enrichEvents(row))[0];

describe("FE-10: кэш карточек мероприятий профиля", () => {
  it("контроль: мероприятие отвечает — карточка доступна, с местом", async () => {
    const { row } = fresh();
    const card = await visit(row);
    expect(card.isAvailable).not.toBe(false);
    expect(card.location).toBe("Тирасполь, набережная");
  });

  it("контроль: 404 (мероприятие в архиве) — карточка недоступна", async () => {
    const card = await visit([{ eventId: "0f000000-0000-4000-8000-000000000404", title: "Архив", startsAt: "2026-01-01T10:00:00Z" }]);
    expect(card.isAvailable).toBe(false);
  });

  const TEMPORARY: [string, RouteResult][] = [
    ["401", phpError(401, "Требуется вход в систему. Войдите и повторите действие.", "Unauthorized")],
    ["403", php403],
    ["500", php500],
    ["таймаут", "timeout"],
  ];
  for (const [name, failure] of TEMPORARY) {
    it(`временный отказ ${name} не запоминается: при следующем входе в профиль карточка снова доступна`, async () => {
      const { row } = fresh();
      next.push(failure);
      await visit(row);

      const again = await visit(row);

      expect(again.isAvailable, "карточка «недоступна» до перезагрузки страницы").not.toBe(false);
      expect(again.location).toBe("Тирасполь, набережная");
    });
  }

  it("успешный ответ не вечен: через час правки мероприятия видны без перезагрузки", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-18T09:00:00Z"));
    const { event, row } = fresh();
    await visit(row);
    event.location = "Бендеры, крепость";

    vi.setSystemTime(new Date("2026-12-18T10:00:01Z"));
    const later = await visit(row);

    expect(later.location).toBe("Бендеры, крепость");
  });
});
