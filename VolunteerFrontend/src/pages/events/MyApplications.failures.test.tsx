import { beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { EventsPage } from "./EventsPage";
import { EventDetailPage } from "./EventDetailPage";
import { FakeServer, type RouteResult } from "../../test/fakeServer";
import { php500, php503, PhpWorld, phpEvent, phpUser } from "../../test/phpBackend";
import { renderRoutes } from "../../test/render";

/**
 * TEST-3, сценарий 5 реестра (FE-9): «мои заявки» (GET /api/users/me/participations) не загрузились.
 * У волонтёра уже есть заявка на рассмотрении. Если список его заявок не пришёл, интерфейс не знает, подана ли заявка,
 * и не должен уверенно предлагать «Подать заявку»: клик даст 409 «Вы уже подали заявку».
 * Сервер — модель PHP (PhpWorld): заявки лежат в world.participations, подменяется только сеть.
 */

let server: FakeServer;
let world: PhpWorld;
const volunteer = phpUser(1);
const event = phpEvent(1, { title: "Уборка набережной", maxParticipants: 10 });

beforeEach(() => {
  cleanup();
  localStorage.clear();
  server = new FakeServer();
  world = new PhpWorld(server);
  world.events = [event];
  world.signIn(volunteer);
  world.addParticipation(event.id, volunteer.id, "Pending");
});

const failures: [string, RouteResult][] = [
  ["500", php500],
  ["503", php503],
  ["таймаут", "timeout"],
];

const openAfisha = () => renderRoutes([{ path: "/events", element: <EventsPage /> }], ["/events"]);
const openCard = () => renderRoutes([{ path: "/events/:id", element: <EventDetailPage /> }], [`/events/${event.id}`]);
const applyButton = () => screen.queryByRole("button", { name: /Подать заявку/ });
/** Ждём, пока запрос «моих заявок» дойдёт до сервера и страница отрисует ответ. */
const mineRequested = () => waitFor(() => expect(server.requestLog).toContain("GET /api/users/me/participations"), { timeout: 3000 });

describe("Сценарий 5: «мои заявки» загрузились (контроль: эти тесты зелёные)", () => {
  it("афиша: у мероприятия с заявкой кнопка «Заявка подана»", async () => {
    openAfisha();

    expect(await screen.findByRole("button", { name: /Заявка подана/ }, { timeout: 3000 })).toBeTruthy();
    expect(applyButton()).toBeNull();
  });

  it("карточка мероприятия: «Подать заявку» не предлагается", async () => {
    openCard();
    await screen.findAllByText("Уборка набережной", {}, { timeout: 3000 });
    await mineRequested();

    await waitFor(() => expect(applyButton()).toBeNull());
  });
});

describe("Сценарий 5: «мои заявки» не загрузились (FE-9, красные на текущем коде)", () => {
  it.each(failures)("афиша, %s: кнопка не предлагает подать заявку повторно", async (_name, failure) => {
    world.intercept.mine = () => failure;
    openAfisha();
    await screen.findAllByText("Уборка набережной", {}, { timeout: 3000 });
    await mineRequested();
    await new Promise(r => setTimeout(r, 100));

    expect(applyButton(), "заявка уже подана, но кнопка снова «Подать заявку»").toBeNull();
    expect(screen.getByText(/не удалось проверить/i)).toBeTruthy();
  });

  it("афиша, 500: клик по «Подать заявку» не превращается в ошибку 409, заявка в базе одна", async () => {
    world.intercept.mine = () => php500;
    openAfisha();
    await screen.findAllByText("Уборка набережной", {}, { timeout: 3000 });
    await mineRequested();

    const button = applyButton();
    if (button) fireEvent.click(button);
    await new Promise(r => setTimeout(r, 200));

    expect(world.rowsOf(event.id, volunteer.id)).toHaveLength(1);
    expect(screen.queryByText(/уже подали заявку/), "человек получил ошибку «Вы уже подали заявку»").toBeNull();
  });

  it.each(failures)("карточка мероприятия, %s: не предлагает подать заявку повторно", async (_name, failure) => {
    world.intercept.mine = () => failure;
    openCard();
    await screen.findAllByText("Уборка набережной", {}, { timeout: 3000 });
    await mineRequested();
    await new Promise(r => setTimeout(r, 100));

    expect(applyButton(), "заявка уже подана, но карточка предлагает «Подать заявку»").toBeNull();
    expect(screen.getByText(/не удалось проверить/i)).toBeTruthy();
  });
});
