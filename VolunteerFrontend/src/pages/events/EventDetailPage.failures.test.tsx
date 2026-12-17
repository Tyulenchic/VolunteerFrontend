import { beforeEach, describe, expect, it } from "vitest";
import { cleanup, screen } from "@testing-library/react";
import { EventDetailPage } from "./EventDetailPage";
import { FakeServer, type RouteResult } from "../../test/fakeServer";
import { installPhpPublicApi, php500, php503, phpEvent, type PhpEvent } from "../../test/phpBackend";
import { renderRoutes } from "../../test/render";

/**
 * Карточка мероприятия (/events/:id) против PHP-контракта GET /api/events/{id}.
 * Подменяется только сеть (адаптер axios). «Мероприятие не найдено» допустимо только при настоящем 404 EventNotFound;
 * при 500/503/таймауте человек не должен решить, что мероприятие удалили.
 */

let server: FakeServer;
let db: { events: PhpEvent[] };
const event = phpEvent(7, { title: "Уборка набережной" });

beforeEach(() => {
  cleanup();
  localStorage.clear();
  server = new FakeServer();
  db = { events: [event] };
  installPhpPublicApi(server, db);
});

const openEvent = (id: string) => renderRoutes([{ path: "/events/:id", element: <EventDetailPage /> }], [`/events/${id}`]);
const settled = () => screen.findAllByText(/Не удалось загрузить|Мероприятие не найдено|Уборка набережной/, {}, { timeout: 3000 });

describe("EventDetailPage: ответ сервера есть (контроль: эти тесты зелёные)", () => {
  it("показывает мероприятие из ответа PHP", async () => {
    openEvent(event.id);

    await settled();
    expect(screen.getAllByText("Уборка набережной").length).toBeGreaterThan(0);
    expect(screen.queryByText("Мероприятие не найдено")).toBeNull();
  });

  it("настоящий 404 EventNotFound — «Мероприятие не найдено» уместно", async () => {
    openEvent("0e0000ff-0000-4000-8000-0000000000ff");

    await settled();
    expect(screen.getByText("Мероприятие не найдено")).toBeTruthy();
    expect(screen.queryByText(/Не удалось загрузить/)).toBeNull();
  });
});

describe("EventDetailPage: сервер не ответил — ошибка загрузки, а не «мероприятие удалили»", () => {
  const failures: [string, RouteResult][] = [
    ["500 Internal Server Error", php500],
    ["503 база данных недоступна", php503],
    ["таймаут запроса", "timeout"],
    ["обрыв сети", "network"],
  ];

  it.each(failures)("%s: «Не удалось загрузить», а не «Мероприятие не найдено»", async (_name, failure) => {
    server.routes.set("GET /api/events/:id", () => failure); // мероприятие в базе есть, сервер просто не ответил
    openEvent(event.id);

    await settled();
    expect(server.requestLog).toContain(`GET /api/events/${event.id}`);
    expect(screen.queryByText("Мероприятие не найдено"), "сбой сервера показан как удалённое мероприятие").toBeNull();
    expect(screen.queryByText(/его удалили/)).toBeNull();
    expect(screen.getByText(/Не удалось загрузить/)).toBeTruthy();
  });
});
