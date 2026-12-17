import { beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { EventsPage } from "./EventsPage";
import { FakeServer } from "../../test/fakeServer";
import { installPhpPublicApi, PHP_MAX_TAKE, phpEvent, type PhpEvent } from "../../test/phpBackend";
import { renderRoutes } from "../../test/render";

/**
 * Афиша (/events) на объёме данных. Сервер — модель PHP GET /api/events/actual: опубликованные мероприятия,
 * ORDER BY created_at DESC, take не больше Paging::MAX_TAKE = 100, totalCount по всей выборке.
 * Каждое опубликованное предстоящее мероприятие должно быть доступно пользователю: в списке и через поиск.
 */

let server: FakeServer;
let db: { events: PhpEvent[] };
beforeEach(() => {
  cleanup();
  localStorage.clear();
  server = new FakeServer();
  db = { events: [] };
  installPhpPublicApi(server, db);
});

const seed = (count: number) => { db.events = Array.from({ length: count }, (_, i) => phpEvent(i + 1)); };
const openAfisha = () => renderRoutes([{ path: "/events", element: <EventsPage /> }], ["/events"]);
const settled = () => screen.findAllByText(/Не удалось загрузить мероприятия|Пока нет предстоящих мероприятий|Мероприятие №/, {}, { timeout: 5000 });

/** Названия мероприятий, которые пользователь видит на экране (заголовки билетов). */
const shownTitles = () => new Set(screen.queryAllByRole("heading").map(h => h.textContent ?? "").filter(t => t.startsWith("Мероприятие №")));
const missing = (count: number) => {
  const shown = shownTitles();
  return db.events.slice(0, count).map(e => e.title).filter(t => !shown.has(t));
};

describe("EventsPage: граничные объёмы (контроль: эти тесты зелёные)", () => {
  it("0 мероприятий — пустое состояние без ошибки", async () => {
    openAfisha();

    await settled();
    expect(screen.getByText("Пока нет предстоящих мероприятий")).toBeTruthy();
    expect(screen.queryByText(/Не удалось загрузить/)).toBeNull();
  });

  it(`ровно ${PHP_MAX_TAKE} мероприятий — видны все`, async () => {
    seed(PHP_MAX_TAKE);
    openAfisha();

    await settled();
    expect(missing(PHP_MAX_TAKE)).toEqual([]);
    expect(shownTitles().size).toBe(PHP_MAX_TAKE);
  });
});

describe("EventsPage: больше 100 опубликованных мероприятий", () => {
  it.each([101, 150])("%i мероприятий — пользователь видит все, ни одно не теряется", async (count) => {
    seed(count);
    openAfisha();

    await settled();
    const lost = missing(count);
    expect(lost, `не показаны ${lost.length} из ${count}: ${lost.slice(0, 5).join(", ")}…`).toEqual([]);
    expect(shownTitles().size).toBe(count);
  });

  it("150 мероприятий — самое раннее созданное находится поиском по названию", async () => {
    seed(150);
    openAfisha();
    await settled();

    fireEvent.change(screen.getByLabelText("Поиск мероприятий"), { target: { value: "Мероприятие №001" } });

    expect(screen.queryByText("Ничего не найдено"), "поиск не находит опубликованное мероприятие").toBeNull();
    expect(screen.getByRole("heading", { name: "Мероприятие №001" })).toBeTruthy();
  });
});
